<?php
declare(strict_types=1);

function certificate_data(array $user): array
{
    if ($user['is_admin']) fail(403,'Urkunden stehen persönlichen Gastzugängen zur Verfügung.');
    if (!current_event()['revealed'] || !ceremony_state()['complete']) fail(409,'Die Urkunde wird nach vollständiger Freigabe der Ergebnisse verfügbar.');
    $election=election_state();$admin=certificate_president2_name();
    if (($election['status']??'')!=='complete' || $admin==='') fail(409,'Für die Urkunde fehlen noch Moderatorwahl oder der Name für das zweite Amt.');
    $results=ceremony_results();$own=null;
    foreach($results as $row)if($row['id']===$user['id'])$own=$row;
    if(!$own)fail(404,'Für diesen Zugang liegt kein Ergebnis vor.');
    $data=['questions'=>$own['questions']??[], 'name'=>$own['name'],'president1'=>$election['winner']['name'],'president2'=>$admin];
    // Older snapshots lack the asking-side sum. Recover it only from a complete
    // matching set of retained question records, without modifying the snapshot.
    if (!array_key_exists('askedDurationMs',$data['questions'])) {
        $asked=(int)($data['questions']['asked']??0);
        $history=query('SELECT COUNT(*) AS total,COUNT(duration_ms) AS finished,COALESCE(SUM(duration_ms),0) AS duration FROM presentation_questions WHERE asker_id=? AND accepted_at IS NOT NULL',[$user['id']])->fetch();
        $data['questions']['askedDurationMs']=$asked===0?0:((int)$history['total']===$asked && (int)$history['finished']===$asked?(int)$history['duration']:null);
    }
    foreach(['presentation','words'] as $kind){
        $ranking=ceremony_ranking($results,$kind);$rank=null;
        foreach($ranking as $row)if($row['id']===$user['id'])$rank=$row['rank'];
        $data[$kind]=['rank'=>$rank,'total'=>count($ranking)];
    }
    $today=new DateTimeImmutable('now',new DateTimeZone('Europe/Berlin'));
    $months=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
    $data['date']=$today->format('j').'. '.$months[(int)$today->format('n')-1].' '.$today->format('Y');
    return $data;
}

function certificate_minutes(?int $ms): string
{
    if ($ms===null) return 'Dauer nicht erfasst';
    $minutes=number_format(max(0,$ms)/60000,1,',','');
    if(str_ends_with($minutes,',0'))$minutes=substr($minutes,0,-2);
    if($ms>0 && $minutes==='0')$minutes='< 0,1';
    return $minutes.' '.($minutes==='1'?'Minute':'Minuten');
}

function certificate_pdf(array $data): string
{
    // All font files and code are trusted, fixed, read-only assets outside webroot.
    require_once __DIR__.'/vendor/tfpdf/tfpdf.php';
    require_once __DIR__.'/vendor/tfpdf/font/unifont/ttfonts.php';
    $pdf=new tFPDF('L','pt','A4');
    $pdf->SetAutoPageBreak(false);$pdf->SetMargins(0,0,0);$pdf->AddPage();
    $pdf->AddFont('Serif','','DejaVuSerif.ttf',true);
    $pdf->AddFont('Serif','B','DejaVuSerif-Bold.ttf',true);
    $pdf->AddFont('Serif','I','DejaVuSerif-Italic.ttf',true);
    $pdf->AddFont('Sans','','DejaVuSans.ttf',true);
    $pdf->SetTitle('Mut zum Aluhut - Urkunde des Selbstbestimmten',true);$pdf->SetAuthor('Mut zum Aluhut',true);
    $w=$pdf->GetPageWidth();$h=$pdf->GetPageHeight();
    $pdf->SetFillColor(250,247,239);$pdf->Rect(0,0,$w,$h,'F');
    $pdf->SetDrawColor(166,138,80);$pdf->SetLineWidth(1.1);$pdf->Rect(22,22,$w-44,$h-44);
    $pdf->SetDrawColor(206,190,150);$pdf->SetLineWidth(.4);$pdf->Rect(28,28,$w-56,$h-56);
    $ink=[36,40,32];$red=[153,31,48];
    $write=function(float $x,float $y,float $width,string $text,float $size=12,string $font='Sans',string $style='',array $color=[36,40,32],string $align='C') use($pdf):void {
        $pdf->SetFont($font,$style,$size);
        if($pdf->GetStringWidth($text)>$width)$pdf->SetFont($font,$style,max(7,$size*$width/$pdf->GetStringWidth($text)));
        $pdf->SetTextColor(...$color);$pdf->SetXY($x,$y);$pdf->Cell($width,$size*1.3,$text,0,0,$align);
    };
    $x=$w/2;$contentLeft=60;$contentWidth=$w-2*$contentLeft;
    $center=function(float $y,string $text,float $size=12,string $font='Sans',string $style='',array $color=[36,40,32]) use($write,$contentLeft,$contentWidth):void {
        $write($contentLeft,$y,$contentWidth,$text,$size,$font,$style,$color);
    };
    $pdf->SetDrawColor(...$red);$pdf->SetLineWidth(1.5);
    foreach([[$x,48,$x+15,71],[$x+15,71,$x,78],[$x,78,$x-15,71],[$x-15,71,$x,48],[$x-15,71,$x,64],[$x,64,$x+15,71]] as $line)$pdf->Line(...$line);
    $center(87,'MUT ZUM ALUHUT',11,'Serif','B');
    $center(125,'Urkunde des Selbstbestimmten',34,'Serif','',$red);
    $center(183,'Diese Urkunde wird verliehen an',12,'Serif','I');
    $center(211,$data['name'],43,'Serif','B');
    $pdf->SetDrawColor(179,155,104);$pdf->SetLineWidth(.7);$pdf->Line($x-187,272,$x+187,272);
    $pdf->SetDrawColor(201,192,170);$pdf->SetLineWidth(.6);$pdf->Line($x,301,$x,397);
    foreach([['presentation',$x-300,'PRÄSENTATIONSBEWERTUNG'],['words',$x,'WÖRTER-RANKING']] as [$kind,$left,$label]){
        $rank=$data[$kind]['rank'];$total=$data[$kind]['total'];
        $write($left,303,300,$rank===null?'Nicht gewertet':$rank.'. Platz',$rank===null?23:34,'Serif','',$red);
        $write($left,350,300,$rank===null?'Kein bewerteter Vortrag':'von '.$total.' Teilnehmenden',10);
        $write($left,373,300,$label,8);
    }
    $q=$data['questions']??[];
    // Historical result snapshots already contain completed sessions and duration_ms.
    // Preserve those frozen values; never recalculate rankings or mutate old results.
    $received=$q['received']??$q['sessions']??0;
    $asked=(int)($q['asked']??0);
    $askedDuration=certificate_minutes($q['askedDurationMs']??($asked===0?0:null));
    $receivedDuration=certificate_minutes((int)($q['durationMs']??0));
    $center(401,'Fragen an andere gestellt: '.$asked.' ('.$askedDuration.')',10);
    $center(417,'Fragen von anderen erhalten: '.$received.' ('.$receivedDuration.')',10);
    $center(439,'Ausgestellt von der BRD GmbH',12,'Serif','I');
    $center(461,'Die Minister handeln im Namen von König Peter Fitzek („Königreich Deutschland“).',10,'Serif');
    $footerWidth=($w-104-40)/3;
    $write(52,499,$footerWidth,'AUSGESTELLT AM',7,'Sans','',$ink);
    $write(52,518,$footerWidth,$data['date'],11,'Sans','',$ink);
    foreach([[52+$footerWidth+20,$data['president1'],'Propaganda- & Erleuchtungsminister'],[52+2*($footerWidth+20),$data['president2'],'Minister für Matrix-Störung & Elektrosmog']] as [$left,$name,$role]){
        $pdf->SetDrawColor(184,181,169);$pdf->SetLineWidth(.6);$pdf->Line($left,500,$left+$footerWidth,500);
        $pdf->SetFont('Serif','',11);$size=min(11,11*580/max(1,$pdf->GetStringWidth($name)));
        $pdf->SetFont('Serif','',$size);$pdf->SetTextColor(...$ink);$pdf->SetXY($left,512);$pdf->MultiCell($footerWidth,12,$name,0,'C');
        $pdf->SetFont('Sans','',8);$pdf->SetXY($left,548);$pdf->MultiCell($footerWidth,9,$role,0,'C');
    }
    return $pdf->Output('S');
}
