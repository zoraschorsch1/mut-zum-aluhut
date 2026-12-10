<?php
declare(strict_types=1);

function pizza_enabled(): bool {
    return query("SELECT setting_value FROM settings WHERE setting_key='pizza_enabled'")->fetchColumn() === '1';
}
function pizza_order(string $userId): ?array {
    $row = query('SELECT size,wish,revision,updated_at FROM pizza_orders WHERE user_id=?', [$userId])->fetch();
    return $row ? ['size'=>$row['size'],'wish'=>$row['wish'],'revision'=>(int)$row['revision'],'updatedAt'=>(int)$row['updated_at']] : null;
}
function pizza_required(array $user): bool {
    return !$user['is_admin'] && pizza_enabled() && pizza_order($user['id']) === null;
}
function require_pizza(array $user): void {
    if (pizza_required($user)) fail(403, 'Bitte beantworte zuerst die Pizza-Abfrage.');
}
function pizza_state(array $user): array {
    $out = ['enabled'=>pizza_enabled(), 'order'=>$user['is_admin'] ? null : pizza_order($user['id'])];
    if ($user['is_admin']) {
        $out['people'] = array_map(fn($r)=>['id'=>$r['id'],'name'=>$r['name'],'order'=>$r['size']===null ? null : ['size'=>$r['size'],'wish'=>$r['wish'],'updatedAt'=>(int)$r['updated_at']]], query('SELECT u.id,u.name,p.size,p.wish,p.updated_at FROM users u LEFT JOIN pizza_orders p ON p.user_id=u.id WHERE u.is_admin=0 AND NOT EXISTS (SELECT 1 FROM test_talks t WHERE t.user_id=u.id) ORDER BY u.name')->fetchAll());
    }
    return $out;
}
// Both actions run under the API's event write lock, including the rechecks below.
function set_pizza_enabled(array $input): void {
    require_user(true);
    if (!is_bool($input['enabled']??null) || !is_bool($input['expectedEnabled']??null)) fail(422, 'Ungültige Bestellfreigabe.');
    if (($input['generation']??null)!==(int)current_event()['generation'] || $input['expectedEnabled']!==pizza_enabled()) fail(409, 'Die Einstellung wurde inzwischen geändert. Bitte aktualisieren.');
    save_setting('pizza_enabled', $input['enabled']?'1':'0');
}
function save_pizza_order(array $input): void {
    $user = require_user(false, false, true, true);
    if ($user['is_admin']) fail(403, 'Bitte verwende zum Bestellen dein Spieler-Konto.');
    if (!pizza_enabled()) fail(409, 'Die Pizzabestellung ist gerade geschlossen.');
    if (($input['generation']??null)!==(int)current_event()['generation']) fail(409, 'Der Abend wurde inzwischen zurückgesetzt.');
    $size=$input['size']??null; $wish=$input['wish']??null;
    if (!is_string($size) || !in_array($size,['small','large','none'],true)) fail(422, 'Bitte eine Größe wählen oder angeben, dass du nichts bestellen möchtest.');
    if ($size === 'none') {
        // An explicit decline is a completed response. Clear any previous pizza wish.
        $wish = '';
    } else {
        if (!is_string($wish) || !mb_check_encoding($wish,'UTF-8')) fail(422, 'Bitte deinen Pizzawunsch eintragen.');
        $wish=trim($wish);
        if (mb_strlen($wish)<1 || mb_strlen($wish)>200 || preg_match('/[\x00-\x1f\x7f]/u',$wish)) fail(422, 'Dein Pizzawunsch braucht 1 bis 200 Zeichen ohne Zeilenumbrüche.');
    }
    $old=pizza_order($user['id']);
    if (!is_int($input['revision']??null) || $input['revision']!==($old['revision']??0)) fail(409, 'Deine Bestellung wurde in einem anderen Fenster geändert. Bitte aktualisieren.');
    query('DELETE FROM pizza_orders WHERE user_id=?',[$user['id']]);
    query('INSERT INTO pizza_orders (user_id,size,wish,revision,updated_at) VALUES (?,?,?,?,?)',[$user['id'],$size,$wish,($old['revision']??0)+1,time()]);
}
