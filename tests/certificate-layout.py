import io,subprocess,pdfplumber
from pathlib import Path
root=Path.cwd()
php=root/'.runtime/php/php.exe'
base={'name':'Testian','president1':'Max','president2':'Fabian','date':'30. November 2026','presentation':{'rank':None,'total':6},'words':{'rank':4,'total':6}}
import json
cases=[({'asked':2,'received':4,'answered':3,'durationMs':420000},'4 (7 Minuten)'),({'asked':2,'sessions':4,'answered':3,'durationMs':420000},'4 (7 Minuten)'),({'received':1,'durationMs':60000},'1 (1 Minute)'),({'received':1,'durationMs':90000},'1 (1,5 Minuten)'),({'received':1,'durationMs':500},'1 (< 0,1 Minuten)'),({},'0 (0 Minuten)')]
for stats,expected in cases:
 stats['asked']=4;stats['askedDurationMs']=420000
 data=base|{'questions':stats}
 result=subprocess.run([str(php),'-d','extension_dir='+str(root/'.runtime/php/ext'),'-d','extension=mbstring','-r',"require 'app/certificate.php'; echo certificate_pdf(json_decode(stream_get_contents(STDIN),true));"],input=json.dumps(data).encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True)
 assert not result.stderr,result.stderr
 with pdfplumber.open(io.BytesIO(result.stdout)) as pdf:
  assert len(pdf.pages)==1
  page=pdf.pages[0];text=page.extract_text();assert 'Fragen von anderen erhalten: '+expected in text,text
  assert 'Fragen an andere gestellt: 4 (7 Minuten)' in text
  assert 'Fragen beantwortet:' not in text
  assert 'Reichs-' not in text
  assert 'Propaganda- & Erleuchtungsminister' in text
  assert 'Minister für Matrix-Störung & Elektrosmog' in text.replace('\n',' ')
  lines=page.extract_text_lines()
  for prefix in ['MUT ZUM','Urkunde des','Diese Urkunde','Testian','Fragen an andere gestellt:','Fragen von anderen erhalten:','Ausgestellt von','Die Minister']:
   line=next(l for l in lines if l['text'].startswith(prefix));assert abs((line['x0']+line['x1'])/2-page.width/2)<1,(prefix,line)
  for name,center in [('Max',page.width/2),('Fabian',page.width-52-(page.width-144)/6)]:
   line=next(l for l in page.extract_words() if l['text']==name);assert abs((line['x0']+line['x1'])/2-center)<1,(name,line)
 print('PASS center geometry, one page, minute formatting:',expected)
