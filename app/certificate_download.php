<?php
declare(strict_types=1);
try {
    require_once __DIR__.'/bootstrap.php';
    if(!in_array($_SERVER['REQUEST_METHOD'],['GET','HEAD'],true))fail(405,'Bitte verwende den Urkunden-Download.');
    $user=require_user();
    limit_requests([[rate_bucket('certificate-user',$user['id']),6,60],[rate_bucket('certificate-global','global'),120,60]]);
    $data=consistent_read(fn()=>certificate_data(require_user()));
    session_write_close();
    $pdf=certificate_pdf($data);
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="mut-zum-aluhut-ehrenurkunde.pdf"');
    header('Cache-Control: private, no-store, max-age=0');header('Vary: Cookie');
    header('Content-Length: '.strlen($pdf));
    if($_SERVER['REQUEST_METHOD']==='GET')echo $pdf;
}catch(Throwable $error){
    error_log('VSTA certificate '.get_class($error));http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');echo '{"error":"Die Urkunde konnte nicht erstellt werden."}';
}
