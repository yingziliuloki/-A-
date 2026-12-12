"""Run domestic data collection in the signed-in Windows user's personal session."""
import argparse
import ctypes
import json
import os
import sqlite3
import subprocess
import sys
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests

CN = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[1]
PRIVATE = Path(os.environ["LOCALAPPDATA"]) / "AShareSite" / "pages-private"
ORIGIN = "https://ashare-cycle-observatory.pages.dev"
JOBS = {"隔夜公告":"08:30","盘前摘要":"09:00","午盘行情":"11:40","收盘行情":"15:30",
        "公告财报":"20:00"}
CLOSE = {"收盘行情"}
HIDDEN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
def unlock(label):
    # DPAPI decryption is available only to the Windows user who installed the project.
    command = ("$p=Join-Path $env:LOCALAPPDATA 'AShareSite\\pages-private\\"+label+
               ".clixml'; [Console]::Write(([Net.NetworkCredential]::new('',(Import-Clixml -LiteralPath $p))).Password)")
    return subprocess.check_output(["powershell.exe","-NoProfile","-Command",command],creationflags=HIDDEN).decode().strip()

class Collector:
    def __init__(self):
        self.session = requests.Session()
        self.session.headers["X-Collector-Key"] = unlock("collector")
        self.db = sqlite3.connect(PRIVATE/"schedule.sqlite")
        self.db.execute("CREATE TABLE IF NOT EXISTS job(id TEXT PRIMARY KEY, cursor INTEGER, done INTEGER, retry INTEGER, note TEXT)")
        self.db.execute("CREATE TABLE IF NOT EXISTS cache(day TEXT PRIMARY KEY, data TEXT)")
        self.db.commit()

    def api(self, path, data=None):
        response = self.session.request("GET" if data is None else "POST",ORIGIN+"/api/"+path,
                                        json=data,allow_redirects=False,timeout=(8,75))
        response.raise_for_status()
        return response.json()

    def calendar(self, day):
        cached = self.db.execute("SELECT data FROM cache WHERE day=?", (day,)).fetchone()
        if cached: return json.loads(cached[0])
        r=requests.get("https://www.szse.cn/api/report/exchange/onepersistenthour/monthList",
                       params={"month":day[:7]},timeout=15)
        r.raise_for_status()
        days={x["jyrq"]:x["jybz"]=="1" for x in r.json()["data"] if x["jybz"] in ("0","1")}
        if day not in days: raise ValueError("当日交易日历待核实")
        self.db.execute("INSERT OR REPLACE INTO cache VALUES(?,?)",(day,json.dumps(days)))
        self.db.commit()
        return days

    def progress(self, key, kind, state, position, message):
        self.api("log",{"id":key,"kind":kind,"at":datetime.now(timezone.utc).isoformat(),
                        "state":state,"cursor":position,"message":message[:200]})

    def run(self, kind, day, key=None):
        key=key or day+"/"+kind
        saved=self.db.execute("SELECT cursor,done,retry,note FROM job WHERE id=?",(key,)).fetchone()
        if saved and (saved[1] or saved[2]>time.time()): return
        position=saved[0] if saved else 0
        import hashlib
        folder=PRIVATE/"runs"/day/hashlib.sha256(key.encode()).hexdigest()[:12]
        folder.mkdir(parents=True,exist_ok=True)
        try:
            self.progress(key,kind,"运行中",position,"采集交易所名录与研究数据")
            if not (folder/"ready").exists():
                cfg=self.api("config")
                with (folder/"collector.log").open("ab") as log:
                    pin=PRIVATE/"node-path.txt"
                    runtime=pin.read_text("utf8").strip() if pin.exists() else "node"
                    subprocess.run([runtime,str(ROOT/"scripts"/"collect.mjs"),
                                    str(folder),str(cfg["years"])],stdout=log,stderr=log,cwd=ROOT,
                                   timeout=1000,check=True,creationflags=HIDDEN)
                (folder/"ready").touch()
            catalog=json.loads((folder/"catalog.json").read_text("utf8"))
            if catalog["date"]!=day: raise ValueError("采集日期已跨日")
            if not (folder/"checked").exists():
                with (folder/"collector.log").open("ab") as log:
                    subprocess.run([sys.executable,str(ROOT/"pages"/"backfill.py"),str(folder)],
                                   stdout=log,stderr=log,cwd=ROOT,timeout=900,check=True,creationflags=HIDDEN)
                (folder/"checked").touch()
            if position==0:self.api("ingest",{"type":"catalog","data":catalog})
            for i,stock in enumerate(catalog["stocks"][position:],position):
                s=json.loads((folder/(stock["code"]+".json")).read_text("utf8"))
                if not s.get("date"):
                    (folder/"ready").unlink(missing_ok=True)
                    (folder/"checked").unlink(missing_ok=True)
                    raise ValueError(stock["code"]+" 缺少收盘日线")
                if kind in CLOSE and self.calendar(day)[day] and s["date"]!=day and s.get("suspendedOn")!=day:
                    (folder/"ready").unlink(missing_ok=True)
                    (folder/"checked").unlink(missing_ok=True)
                    raise ValueError(stock["code"]+" 当前交易日收盘未确认")
                self.api("ingest",{"type":"stock","data":s})
                position=i+1
                self.db.execute("INSERT OR REPLACE INTO job VALUES(?,?,0,0,'')",(key,position))
                self.db.commit()
            report=self.api("report",{"kind":kind})
            self.progress(key,kind,"完成",position,"已写入 "+str(report["count"])+" 只股票及规则快照")
            self.db.execute("INSERT OR REPLACE INTO job VALUES(?,?,1,0,'')",(key,position))
            self.db.commit()
        except Exception as exc:
            message=str(exc)[:200]
            self.db.execute("INSERT OR REPLACE INTO job VALUES(?,?,0,?,?)",(key,position,int(time.time())+300,message))
            self.db.commit()
            self.progress(key,kind,"待重试",position,message)
            raise

    def step(self):
        now=datetime.now(CN)
        day=now.date().isoformat()
        hm=now.strftime("%H:%M")
        queue=self.api("config").get("requested",[])
        jobs=[("手动刷新",x["id"]) for x in queue]
        for kind,at in JOBS.items():
            if hm<at:continue
            # Missed intraday observations cannot be reconstructed from a later spot quote.
            if kind in ("隔夜公告","盘前摘要","午盘行情") and hm[:2]!=at[:2]:continue
            if kind!="公告财报" and not self.calendar(day)[day]:continue
            jobs.append((kind,None))
        errors=[]
        for kind,key in jobs:
            try:self.run(kind,day,key)
            except Exception as exc:errors.append(str(exc))
        # Working sets older than two days are reproducible. Keep report history in D1.
        from shutil import rmtree
        cutoff=(now.date()-timedelta(days=2)).isoformat()
        runs=PRIVATE/"runs"
        if runs.exists():
            for p in runs.iterdir():
                if p.is_dir() and len(p.name)==10 and p.name<cutoff and p.resolve().parent==runs.resolve():
                    rmtree(p)
        if errors:raise RuntimeError("；".join(errors))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--initial",action="store_true")
    parser.add_argument("--verify",action="store_true")
    args=parser.parse_args()
    if args.verify:
        session=requests.Session()
        public=session.get(ORIGIN+"/api/state",timeout=20).json()
        assert public["readOnly"] and all("note" not in s and "watch" not in s and "review" not in s for s in public["stocks"])
        assert session.get(ORIGIN+"/api/config",timeout=20,headers={"oai-authenticated-user-id":"forged"}).status_code==401
        response=session.post(ORIGIN+"/login",data={"password":unlock("login")},headers={"Origin":ORIGIN},allow_redirects=False,timeout=20)
        assert response.status_code==303 and "__Host-research" in session.cookies
        state=session.get(ORIGIN+"/api/state",timeout=20).json()
        print(json.dumps({"stocks":len(state["stocks"]),"reports":len(state["reports"]),"date":state["date"],"closeDays":sorted(set(x["date"] for x in state["stocks"])),"passed":sum(x["state"]=="全部条件通过" for x in state["stocks"]),"adjusted":sum(x["m"].get("comparable") is not None for x in state["stocks"]),"jobs":[[j["kind"],j["state"]] for j in state["jobs"][:4]]},ensure_ascii=False))
        assert session.post(ORIGIN+"/logout",headers={"Origin":ORIGIN},allow_redirects=False,timeout=20).status_code==303
        assert session.get(ORIGIN+"/api/state",timeout=20).json()["readOnly"]
        return
    kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    mutex=kernel.CreateMutexW(None,False,"Local\\ASharePagesCollector")
    if ctypes.get_last_error()==183:return
    collector=Collector()
    if args.initial:collector.run("上线核验",datetime.now(CN).date().isoformat())
    else: collector.step()

if __name__=="__main__": main()
