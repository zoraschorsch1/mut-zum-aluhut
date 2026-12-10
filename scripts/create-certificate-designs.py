"""Local design study only: ten vector PDF certificates, no application data."""
from pathlib import Path
import math
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.utils import simpleSplit
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output' / 'pdf'
OUT.mkdir(parents=True, exist_ok=True)
FONTS = Path('C:/Windows/Fonts')
for name, file in [('Sans','arial.ttf'),('Bold','arialbd.ttf'),('Black','ariblk.ttf'),('Serif','georgia.ttf'),('SerifBold','georgiab.ttf'),('Italic','georgiai.ttf'),('Mono','consola.ttf'),('MonoBold','consolab.ttf')]:
    pdfmetrics.registerFont(TTFont(name, str(FONTS/file)))
W,H = landscape(A4)
DATE='30. November 2026'
NAME='Alex Muster'
P1='Name Präsident/in 1'
P2='Name Präsident/in 2'
RED='#991F30'; INK='#242820'; PAPER='#FAF7EF'

def color(value): return HexColor(value) if isinstance(value,str) else value
def box(c,x,y,w,h,fill,stroke=None,lw=1,r=0):
    c.setFillColor(color(fill)); c.setStrokeColor(color(stroke or fill)); c.setLineWidth(lw)
    if r: c.roundRect(x,H-y-h,w,h,r,fill=1,stroke=bool(stroke))
    else: c.rect(x,H-y-h,w,h,fill=1,stroke=bool(stroke))
def rule(c,x,y,x2,y2,col=INK,lw=1):
    c.setStrokeColor(color(col));c.setLineWidth(lw);c.line(x,H-y,x2,H-y2)
def text(c,x,y,s,size=12,font='Sans',col=INK,align='left',tracking=None):
    c.saveState()
    c.setFillColor(color(col));c.setFont(font,size)
    if tracking is not None:
        t=c.beginText();t.setTextOrigin(x,H-y-size);t.setFont(font,size);t.setCharSpace(tracking);t.textOut(s);c.drawText(t)
    elif align=='center':c.drawCentredString(x,H-y-size,s)
    elif align=='right':c.drawRightString(x,H-y-size,s)
    else:c.drawString(x,H-y-size,s)
    c.restoreState()
def para(c,x,y,s,width,size=12,font='Sans',col=INK,leading=None,align='left'):
    for i,l in enumerate(simpleSplit(s,font,size,width)):
        text(c,x if align=='left' else x+width/2,y+i*(leading or size*1.5),l,size,font,col,align)
def polygon(c,points,fill,stroke=None,lw=1):
    p=c.beginPath();p.moveTo(points[0][0],H-points[0][1])
    for x,y in points[1:]:p.lineTo(x,H-y)
    p.close();c.setFillColor(color(fill));c.setStrokeColor(color(stroke or fill));c.setLineWidth(lw);c.drawPath(p,fill=1,stroke=bool(stroke))
def circle(c,x,y,r,fill=None,stroke=INK,lw=1):
    c.setStrokeColor(color(stroke));c.setLineWidth(lw)
    if fill:c.setFillColor(color(fill))
    c.circle(x,H-y,r,stroke=1,fill=bool(fill))
def hat(c,x,y,size=26,col=RED,fill=None):
    p=[(x+size*.5,y),(x+size,y+size*.75),(x+size*.5,y+size),(x,y+size*.75)]
    if fill:polygon(c,p,fill,col,1.4)
    else:
        for a,b in zip(p,p[1:]+p[:1]):rule(c,*a,*b,col,1.5)
    rule(c,x,y+size*.75,x+size*.5,y+size*.52,col,1.4);rule(c,x+size*.5,y+size*.52,x+size,y+size*.75,col,1.4)
def brand(c,x,y,col=RED,font='SerifBold',size=12):
    hat(c,x,y,25,col);text(c,x+38,y,'Mut zum Aluhut',size,font,col);text(c,x+38,y+19,'DER THEORIEABEND',7,'Sans',col,tracking=1.3)
def footer(c,y=500,col=INK,line='#B8B5A9',x=52,mono=False):
    f='Mono' if mono else 'Sans'
    text(c,x,y,'AUSGESTELLT AM',7,f,col,tracking=1.2);text(c,x,y+18,DATE,11,f,col)
    for xx,name in [(330,P1),(580,P2)]:
        rule(c,xx,y+1,xx+205,y+1,line,.6)
        text(c,xx,y+12,name,11,'Serif' if not mono else 'Mono',col)
        text(c,xx,y+31,'PRÄSIDENT/IN DES ABENDS',6.8,f,col,tracking=.6)
def sample(c,n,col='#77786C'):
    text(c,30,578,f'ENTWURF {n:02d} / BEISPIELDATEN',6,'Sans',col,tracking=.8)
    text(c,W-30,578,'MUT ZUM ALUHUT',6,'Sans',col,'right')
def ranks(c,y,x1=270,x2=570,col=RED,labelcol=INK,style='serif'):
    for x,rank,label in [(x1,'4.','PRÄSENTATIONSBEWERTUNG'),(x2,'2.','WÖRTER-RANKING')]:
        text(c,x,y,rank+' Platz',34,'Serif' if style=='serif' else 'Bold',col,'center')
        text(c,x,y+47,'von 8 Teilnehmenden',10,'Sans',labelcol,'center')
        text(c,x,y+70,label,8,'Bold',labelcol,'center')

def classic(c):
    box(c,0,0,W,H,PAPER);box(c,22,22,W-44,H-44,PAPER,'#A68A50',1.1);box(c,28,28,W-56,H-56,PAPER,'#CEBE96',.4)
    hat(c,W/2-15,48,30,RED);text(c,W/2,87,'MUT ZUM ALUHUT',11,'SerifBold',INK,'center')
    text(c,W/2,117,'Ehrenurkunde',48,'Serif',RED,'center');text(c,W/2,184,'Diese Urkunde wird verliehen an',12,'Italic',INK,'center')
    text(c,W/2,212,NAME,43,'SerifBold',INK,'center');rule(c,234,272,608,272,'#B39B68',.7)
    ranks(c,303);rule(c,W/2,301,W/2,397,'#C9C0AA',.6)
    text(c,W/2,431,'Für gewagte Theorien, starke Argumente und einen denkwürdigen Abend.',11,'Italic',INK,'center')
    footer(c);sample(c,1)

def classified(c):
    box(c,0,0,W,H,'#EDEBDD');box(c,0,0,24,H,'#303E33');box(c,50,42,196,26,'#303E33');text(c,62,47,'AKTE / ALUHUT / 001',11,'MonoBold','#F7F3E5')
    text(c,W-53,46,'FREIGABE: ERTEILT',10,'MonoBold',RED,'right');rule(c,50,92,W-50,92,'#85907F',.7)
    text(c,50,115,'GEHEIMAKTE',46,'MonoBold','#303E33');text(c,52,172,'BETREFF: AUSSERORDENTLICHE THEORIELEISTUNG',10,'Mono','#303E33')
    text(c,52,220,'PERSON',9,'Mono','#6C7463');text(c,52,241,NAME,37,'MonoBold',INK)
    box(c,52,309,738,63,'#F8F6EC');box(c,52,378,738,63,'#F8F6EC')
    text(c,68,323,'01 / PRÄSENTATIONSBEWERTUNG',11,'Mono',INK);text(c,773,317,'4. Platz / 8',27,'MonoBold',RED,'right')
    text(c,68,392,'02 / WÖRTER-RANKING',11,'Mono',INK);text(c,773,386,'2. Platz / 8',27,'MonoBold',RED,'right')
    text(c,52,457,'Mut zum Aluhut bestätigt: Diese Person war eingeweiht.',10,'Mono','#303E33')
    footer(c,503,mono=True,line='#889480');sample(c,2)

def minimal(c):
    box(c,0,0,W,H,'#FFFFFF');brand(c,50,42,INK,'Sans',11);box(c,50,110,44,6,RED)
    text(c,50,153,'Das bleibt.',52,'Serif',INK);text(c,52,224,'Deine Urkunde für den Theorieabend.',12,'Sans','#70756B')
    text(c,50,298,NAME,41,'Bold',INK);para(c,52,362,'Du hast präsentiert, mitgedacht und hinterfragt. Hier ist dein Ergebnis.',290,12,col='#70756B')
    rule(c,426,143,426,445,'#D9DDD5',.7)
    for y,r,label in [(153,'4.','Präsentationsbewertung'),(308,'2.','Wörter-Ranking')]:
        text(c,475,y,r,66,'Bold',RED);text(c,575,y+17,'Platz von 8',15,'Sans',INK);text(c,477,y+87,label,12,'Sans','#70756B');rule(c,475,y+120,788,y+120,'#D9DDD5',.6)
    footer(c,505,col='#454A40',line='#CFD4CA');sample(c,3)

def gala(c):
    bg='#172727';gold='#CFAD6F';cream='#F2E8D6';box(c,0,0,W,H,bg)
    for inset in [20,26]:
        rule(c,inset,70,inset,H-70,gold,.5);rule(c,W-inset,70,W-inset,H-70,gold,.5)
        for top in [True,False]:
            yy=26 if top else H-26;direction=1 if top else -1
            for xx,dx in [(inset,1),(W-inset,-1)]:
                rule(c,xx,yy+44*direction,xx+44*dx,yy+44*direction,gold,.7);rule(c,xx+44*dx,yy+44*direction,xx+44*dx,yy,gold,.7);rule(c,xx+44*dx,yy,xx+170*dx,yy,gold,.7)
    hat(c,W/2-13,36,26,gold);text(c,W/2,77,'MUT ZUM ALUHUT',10,'Sans',gold,'center')
    text(c,W/2,111,'Die goldene Nacht',40,'Serif',cream,'center');text(c,W/2,169,'URKUNDE FÜR',8,'Sans',gold,'center')
    text(c,W/2,195,NAME,43,'SerifBold',cream,'center');rule(c,275,262,566,262,gold,.5)
    ranks(c,290,col=gold,labelcol=cream)
    text(c,W/2,421,'Ein Abend. Viele Wahrheiten. Ein bleibender Eindruck.',11,'Italic',cream,'center')
    footer(c,500,cream,'#738077',x=80);sample(c,4,'#A3B1A4')

def poster(c):
    orange='#F25B35';pink='#F5B6C5';box(c,0,0,W,H,orange);box(c,0,0,180,H,INK)
    c.saveState();c.translate(65,H-53);c.rotate(-90);c.setFillColor(color('#F7F1DC'));c.setFont('Black',48);c.drawString(0,0,'AUSGEZEICHNET.');c.restoreState()
    text(c,212,40,'MUT ZUM ALUHUT',12,'Black',INK);text(c,788,42,'URKUNDE',9,'Bold',INK,'right')
    text(c,212,103,NAME,48,'Black',INK);text(c,215,174,'GROSSE THEORIEN. BLEIBENDER EINDRUCK.',10,'Bold',INK)
    for x,r,label in [(212,'4.','PRÄSENTATION'),(508,'2.','WÖRTER-RANKING')]:
        box(c,x,224,280,203,pink if x==212 else '#F7EFDC')
        text(c,x+20,239,r,82,'Black',INK);text(c,x+23,338,'PLATZ VON 8',13,'Black',INK);text(c,x+23,391,label,10,'Bold',INK)
    text(c,214,451,'Dafür gibt es etwas Schriftliches.',14,'Serif',INK)
    rule(c,212,490,789,490,INK,.7);text(c,212,502,'AUSGESTELLT AM '+DATE.upper(),9,'Bold',INK)
    for x,name in [(212,P1),(508,P2)]:text(c,x,527,name,11,'Bold',INK);text(c,x,548,'PRÄSIDENT/IN DES ABENDS',7,'Sans',INK)
    sample(c,5,'#F7F1DC')

def blueprint(c):
    bg='#113D53';faint='#245267';white='#EBF4EC';cyan='#80D6CB';box(c,0,0,W,H,bg)
    for x in range(0,850,20):rule(c,x,0,x,H,faint,.2)
    for y in range(0,600,20):rule(c,0,y,W,y,faint,.2)
    brand(c,47,36,cyan,'MonoBold',12);text(c,W-48,44,'PROTOKOLL 06 / THEORIEABEND',9,'Mono',cyan,'right')
    rule(c,48,91,794,91,cyan,.7);text(c,48,119,'Forschungsnachweis',38,'Sans',white);text(c,50,174,'FÜR ANGEWANDTE SPEKULATION UND PRÄZISES ZUHÖREN',9,'Mono',cyan)
    text(c,50,217,NAME,37,'MonoBold',white)
    for x,r,label in [(48,'4.','PRÄSENTATIONSBEWERTUNG'),(431,'2.','WÖRTER-RANKING')]:
        box(c,x,286,363,144,bg,cyan,.6);text(c,x+19,303,label,9,'Mono',cyan);text(c,x+18,327,r,52,'MonoBold',white);text(c,x+116,344,'PLATZ VON 8',14,'Mono',white);text(c,x+19,407,'STATUS: AUSGEWERTET',8,'Mono',cyan)
    text(c,50,456,'Ergebnis geprüft. Theorie weiterhin umstritten.',10,'Mono',white)
    footer(c,506,white,'#80D6CB',mono=True);sample(c,6,'#99C3CD')

def branch(c,cx,cy,side=1):
    col='#63795C';rule(c,cx,cy+70,cx+side*16,cy-63,col,1)
    for i in range(8):
        yy=cy+49-i*14;xx=cx+side*(i*1.8)
        for direction in [-1,1]:
            c.saveState();c.translate(xx,H-yy);c.rotate(direction*33+side*9);c.setFillColor(color(col));c.ellipse(-3,0,3,18,fill=1,stroke=0);c.restoreState()
def laurel(c):
    cream='#F5F2E7';sage='#526A4C';box(c,0,0,W,H,cream)
    box(c,0,0,W,11,sage);brand(c,54,45,sage)
    text(c,W/2,119,'Mit Mut ausgezeichnet.',38,'Serif',sage,'center');text(c,W/2,176,'Urkunde des Theorieabends',12,'Italic',sage,'center')
    branch(c,111,278,-1);branch(c,W-111,278,1)
    text(c,W/2,221,NAME,45,'SerifBold',INK,'center');text(c,W/2,285,'Für Neugier, Einfallsreichtum und gute Unterhaltung.',11,'Sans',sage,'center')
    ranks(c,336,col=sage,labelcol=INK)
    rule(c,54,475,W-54,475,'#B5C0AC',.7);footer(c,506,col=sage,line='#A4B299');sample(c,7)

def newspaper(c):
    bg='#F6F2E7';box(c,0,0,W,H,bg);text(c,W/2,34,'MUT ZUM ALUHUT',37,'SerifBold',INK,'center');rule(c,42,87,800,87,INK,2);rule(c,42,93,800,93,INK,.5)
    text(c,43,104,'SONDERAUSGABE / DIE URKUNDE',8,'Mono',RED);text(c,800,104,'AUSGESTELLT AM '+DATE.upper(),8,'Mono',INK,'right')
    text(c,43,146,'Ein Name macht Theorie.',36,'SerifBold',INK);text(c,45,203,NAME,43,'Serif',RED);rule(c,44,269,800,269,INK,.7)
    rule(c,291,291,291,451,'#AAA89C',.5);rule(c,550,291,550,451,'#AAA89C',.5)
    text(c,45,290,'DIE AUSZEICHNUNG',9,'Bold',INK);para(c,45,317,'Für einen Abend voller gewagter Thesen, überraschender Wendungen und unerschütterlicher Überzeugung.',217,12,'Serif',INK,18)
    for x,r,label in [(317,'4.','Präsentationsbewertung'),(577,'2.','Wörter-Ranking')]:
        text(c,x,290,'DAS ERGEBNIS',8,'Mono',RED);text(c,x,318,r,58,'SerifBold',INK);text(c,x,390,'Platz von 8',13,'Serif',INK);text(c,x,428,label,10,'Sans',INK)
    rule(c,44,478,800,478,INK,.8);footer(c,502,x=44);sample(c,8)

def foil(c):
    box(c,0,0,W,H,'#FCFCFA');box(c,0,0,300,H,'#E2E5E4')
    polygon(c,[(0,0),(300,0),(0,390)],'#F0F1F0');polygon(c,[(300,0),(300,595),(0,390)],'#CAD0CE');polygon(c,[(0,390),(300,595),(0,595)],'#E9ECEA')
    polygon(c,[(150,140),(258,326),(149,374),(42,326)],'#F5F6F5','#818A87',.7)
    polygon(c,[(150,140),(149,277),(42,326)],'#B0B8B5');polygon(c,[(150,140),(258,326),(149,277)],'#FAFAF8');polygon(c,[(42,326),(149,277),(149,374)],'#D7DDDA');polygon(c,[(149,277),(258,326),(149,374)],'#949F9A')
    text(c,150,423,'MUT ZUM',12,'Sans','#48524B','center');text(c,150,443,'ALUHUT',27,'SerifBold','#48524B','center');text(c,150,493,'DIE IDEE BLEIBT.',8,'Sans','#48524B','center')
    text(c,343,48,'EINE URKUNDE. VIELE THEORIEN.',8,'Sans','#69746C',tracking=.8);text(c,343,106,'Ausgezeichnet.',37,'Serif',INK);text(c,343,170,NAME,35,'Bold',INK)
    for y,r,label in [(245,'4.','Präsentationsbewertung'),(341,'2.','Wörter-Ranking')]:
        rule(c,343,y,793,y,'#B6BFBA',.6);text(c,343,y+13,r,42,'Serif',RED);text(c,427,y+21,label,12,'Sans',INK);text(c,427,y+45,'Platz von 8 Teilnehmenden',10,'Sans','#69746C')
    text(c,343,452,'AUSGESTELLT AM '+DATE.upper(),8,'Sans','#69746C')
    for x,name in [(343,P1),(580,P2)]:rule(c,x,505,x+209,505,'#AEB8B0',.6);text(c,x,517,name,10,'Serif',INK);text(c,x,538,'PRÄSIDENT/IN DES ABENDS',6.8,'Sans','#69746C')
    sample(c,9)

def official(c):
    cream='#EAE1CD';ink='#3D352B';box(c,0,0,W,H,cream);box(c,31,31,W-62,H-62,cream,ink,.8)
    text(c,53,49,'AMT FÜR ANGEWANDTE THEORIE',9,'MonoBold',ink);text(c,W-53,49,'VORGANG 10 / URKUNDE',9,'Mono',ink,'right');rule(c,52,76,790,76,ink,.6)
    text(c,W/2,102,'Amtlich bestätigt.',40,'SerifBold',ink,'center');text(c,W/2,158,'Mut zum Aluhut',13,'Italic',ink,'center')
    text(c,54,209,'HIERMIT WIRD BESCHEINIGT, DASS',9,'Mono',ink);text(c,54,234,NAME,37,'Serif',ink)
    text(c,54,293,'am Theorieabend teilgenommen und folgende Platzierungen erreicht hat:',11,'Serif',ink)
    for y,label,r in [(332,'Präsentationsbewertung','4. Platz von 8'),(384,'Wörter-Ranking','2. Platz von 8')]:
        rule(c,54,y,788,y,'#958A77',.5);text(c,65,y+14,label,12,'Mono',ink);text(c,776,y+12,r,17,'MonoBold',RED,'right')
    rule(c,54,436,788,436,'#958A77',.5);text(c,54,452,'Die Theorie ist unbestätigt. Die Teilnahme ist es nicht.',11,'Italic',ink)
    footer(c,505,ink,'#9E9179',x=54,mono=True);sample(c,10)

DESIGNS=[('ehrenurkunde','Die Ehrenurkunde',classic),('geheimakte','Geheimakte',classified),('klare-kante','Klare Kante',minimal),('goldene-nacht','Die goldene Nacht',gala),('ausgezeichnet','Laut & ausgezeichnet',poster),('forschungsnachweis','Forschungsnachweis',blueprint),('lorbeer','Der Lorbeer',laurel),('sonderausgabe','Die Sonderausgabe',newspaper),('silberfolie','Silberfolie',foil),('amtlich','Amtlich bestätigt',official)]

def make_canvas(path,title):
    c=canvas.Canvas(str(path),pagesize=(W,H),pageCompression=1)
    c.setTitle(title);c.setAuthor('Mut zum Aluhut');c.setSubject('Designentwürfe mit Beispieldaten; keine echten Ergebnisse')
    return c

combined=OUT/'urkunden-entwuerfe.pdf';c=make_canvas(combined,'Mut zum Aluhut - 10 Urkundenentwürfe')
for i,(slug,title,draw) in enumerate(DESIGNS,1):
    draw(c);c.showPage()
    one=make_canvas(OUT/f'urkunde-{i:02d}-{slug}.pdf',f'{i:02d} - {title}');draw(one);one.showPage();one.save()
c.save()
reader=PdfReader(combined)
assert len(reader.pages)==10
for i,p in enumerate(reader.pages,1):
    s=p.extract_text()
    for required in [NAME,P1,P2]:assert required in s,(i,required)
    assert DATE.lower() in s.lower(),(i,'date')
    assert '4.' in s and '2.' in s and '8' in s,(i,'rankings')
print(f'Created and text-verified {len(reader.pages)} A4 landscape certificates, combined and individual PDFs.')
