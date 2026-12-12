"""Fill missing completed daily bars from BaoStock's daily history and factor tables."""
import json
import socket
import sys
from datetime import datetime,timedelta,timezone
from pathlib import Path
import baostock as bs

def records(result):
    while result.error_code=="0" and result.next():
        yield dict(zip(result.fields,result.get_row_data()))
    if result.error_code!="0":raise RuntimeError(result.error_msg)

folder=Path(sys.argv[1])
cat=json.loads((folder/"catalog.json").read_text("utf8"))
now=datetime.now(timezone(timedelta(hours=8)))
today=now.date().isoformat()
dates={d:v for cal in cat["cal"].values() for d,v in cal["days"].items()}
latest=max(d for d,v in dates.items() if v and (d<today or (d==today and now.strftime("%H:%M")>="15:30")))
socket.setdefaulttimeout(20)
if bs.login().error_code!="0":raise RuntimeError("BaoStock login failed")
try:
    for meta in cat["stocks"]:
        path=folder/(meta["code"]+".json")
        s=json.loads(path.read_text("utf8"))
        if s.get("date")==latest and s.get("factors") and s["history"][0][0]==s["listed"]:continue
        code=s["exchange"].lower()+"."+s["code"]
        fields="date,open,close,high,low,volume,tradestatus"
        rows=list(records(bs.query_history_k_data_plus(code,fields,start_date=s["listed"],end_date=latest,frequency="d",adjustflag="3")))
        if any(r["date"]==latest and r["tradestatus"]=="0" for r in rows):
            s["suspendedOn"]=latest
            s["warnings"].append("当日停牌")
        data=[[x["date"],x["open"],x["close"],x["high"],x["low"],float(x["volume"])/100] for x in rows if x["tradestatus"]=="1" and x["close"] and float(x["close"])>0]
        if not data or (s.get("date") and data[-1][0]<s["date"]):continue
        if s.get("date")==data[-1][0] and s["close"] is not None and abs(float(data[-1][2])-s["close"])>0.005:
            s["warnings"].append("两个日线来源收盘价冲突")
            s["factors"]=None
            path.write_text(json.dumps(s,ensure_ascii=False),"utf8")
            continue
        factors=list(records(bs.query_adjust_factor(code,start_date=s["listed"],end_date=data[-1][0])))
        schedule=sorted((v["dividOperateDate"],float(v["backAdjustFactor"])) for v in factors if v["backAdjustFactor"])
        s.update(history=data,date=data[-1][0],close=float(data[-1][2]),factors=None)
        if schedule and schedule[0][0]<=s["listed"] and all(x[1]>0 for x in schedule):
            s["factors"]={row[0]:next(f for d,f in reversed(schedule) if d<=row[0]) for row in data}
            s["sources"]["adjustment"]="https://www.baostock.com/?code="+code+"&data=adjust_factor"
        s["sources"]["prices"]="https://www.baostock.com/?code="+code+"&end="+latest
        s["collected"]=datetime.now(timezone.utc).isoformat()
        s["warnings"]=[x for x in s["warnings"] if x not in ("已收盘日线","历史行情") and not(s["factors"] and x=="除权参考价链待核实")]
        path.write_text(json.dumps(s,ensure_ascii=False),"utf8")
finally:bs.logout()
