const themeFields={
 '民生涨价':['产品与调价日期','涨价前后价格及幅度','涨价原因','产品收入占比','原材料成本变化','股价历史波动核查'],
 '突破性科技':['技术成果与适用产品','专利或技术文献','权威验证或认证','量产进展','订单或客户验证','相关业务实际收入']
};
let themeName='民生涨价';
function themesView(){
 const stocks=S.stocks.filter(permitted),list=S.themes.filter(x=>x.topic===themeName);
 return '<div class="toolbar">'+Object.keys(themeFields).map(x=>'<button class="btn '+(themeName===x?'':'secondary')+'" data-theme="'+x+'">'+x+'</button>').join('')+'</div>'+card(themeName+'观察池',list.length?table(['公司','核查时间','核查依据','来源',''],list.map(x=>[stockLink(byCode(x.code)),local(x.reviewed),'<details><summary>六项核查记录</summary>'+JSON.parse(x.evidence).map((s,i)=>'<div>'+themeFields[themeName][i]+' · '+e(s)+'</div>').join('')+'</details>',link('查看依据',x.source),'<button class="link" data-remove-theme="'+x.code+'">移出专题</button>'])):empty('当前没有完成六项证据核查的股票。'))+card('登记已核实的研究依据','<form id="themedata"><div class="settings"><label>公司<select name="code">'+stocks.map(s=>'<option value="'+s.code+'">'+e(s.name)+' · '+s.code+'</option>').join('')+'</select></label><label>公司公告或权威来源<input name="source" type="url" required></label>'+themeFields[themeName].map((label,i)=>'<label>'+label+'<textarea name="item'+i+'" rows="2" maxlength="1800" required></textarea></label>').join('')+'</div><p><button class="btn">保存核查并纳入专题</button></p></form>')
}
document.addEventListener('click',async ev=>{const b=ev.target.closest('button');if(!b)return;try{if(b.dataset.theme){themeName=b.dataset.theme;render()}if(b.dataset.removeTheme){await api('theme',{code:b.dataset.removeTheme,topic:themeName,remove:true});await reload()}if(b.dataset.act==='xlsx')exportSheet()}catch(err){fail(err)}});
async function saveTheme(f){const d=new FormData(f);await api('theme',{code:d.get('code'),topic:themeName,source:d.get('source'),evidence:themeFields[themeName].map((_,i)=>d.get('item'+i))})}
function exportSheet(){
 const rows=[['代码','名称','板块','交易所','行业','上市日期','行情日期','发行价','可比发行价','收盘价','实际破发 %','归母净利润','扣非净利润','经营现金流','资产负债率 %','状态'],...poolRows().map(s=>[s.code,s.name,s.board,s.exchange,s.industry,s.listed,s.date,s.issue,s.m.comparable,s.close,s.m.discount,s.earnings,s.adjustedEarnings,s.cash,s.debt,s.state])];
 const xml=t=>String(t??'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
 const sheet=rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>{const a=String.fromCharCode(65+j)+(i+1);return Number.isFinite(v)?'<c r="'+a+'"><v>'+v+'</v></c>':'<c r="'+a+'" t="inlineStr"><is><t>'+xml(v)+'</t></is></c>'}).join('')+'</row>').join('');
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships', ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const relationships=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
 const files={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':relationships('officeDocument','xl/workbook.xml'),'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="研究股票池" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':relationships('worksheet','worksheets/sheet1.xml'),'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+sheet+'</sheetData></worksheet>'};
 const zip=zipStored(files),a=document.createElement('a');a.href=URL.createObjectURL(new Blob(zip,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));a.download=S.date+'股票池.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function zipStored(files){
 const parts=[],directory=[],enc=new TextEncoder();let offset=0,dirSize=0;
 const header=(n,items)=>{const bytes=new Uint8Array(n),view=new DataView(bytes.buffer);for(const [at,size,value] of items){if(size===4)view.setUint32(at,value,true);else view.setUint16(at,value,true)}return bytes};
 for(const [path,text] of Object.entries(files)){
   const name=enc.encode(path),data=enc.encode(text);let crc=0xffffffff;
   for(const b of data){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}crc=(crc^0xffffffff)>>>0;
   const len=data.length;
   const local=header(30,[[0,4,0x04034b50],[4,2,20],[14,4,crc],[18,4,len],[22,4,len],[26,2,name.length]]);
   const central=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[16,4,crc],[20,4,len],[24,4,len],[28,2,name.length],[42,4,offset]]);
   parts.push(local,name,data);directory.push(central,name);offset+=30+name.length+len;dirSize+=46+name.length;
 }
 const count=Object.keys(files).length;
 return [...parts,...directory,header(22,[[0,4,0x06054b50],[8,2,count],[10,2,count],[12,4,dirSize],[16,4,offset]])];
}
