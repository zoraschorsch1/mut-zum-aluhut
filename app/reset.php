<?php
declare(strict_types=1);

/** Caller must hold the event write lock inside a transaction. */
function reset_evening(bool $factoryReset): void
{
    query('DELETE FROM pizza_orders');
    save_setting('pizza_enabled','0');
    query('DELETE FROM presentation_questions');
    query('DELETE FROM recording_phrase_choices');
    if ($factoryReset) {
        save_setting('question_limit','3');
        save_setting('question_request_seconds','30');
        save_setting('question_rejection_seconds','60');
        save_setting('recording_max_seconds','5');
        save_setting('recordings_enabled','1');
        query('DELETE FROM recording_phrases');
        foreach(initial_recording_phrases() as $phrase) query('INSERT INTO recording_phrases (id,text) VALUES (?,?)',[bin2hex(random_bytes(16)),$phrase]);
    }
    // Reusable sound library survives an evening reset; notifications do not.
    if ($factoryReset) query('DELETE FROM question_sounds');
    if ($factoryReset) query('DELETE FROM player_recordings');
    save_setting('question_sound_events','[]');
    save_setting('question_sound_sequence','0');
    query('DELETE FROM presentation_live');
    query($factoryReset ? 'DELETE FROM users' : 'DELETE FROM users WHERE is_admin=0');
    // Additional admins may have participated before being promoted. Keep their
    // accounts, but never carry that evening's game/upload data into the next one.
    query('DELETE FROM ratings');
    query('DELETE FROM presentation_uploads');
    query("UPDATE users SET words='[]',bingo='[]',marked='[]',presented=0 WHERE is_admin=1");
    query("UPDATE presentation_profiles SET is_presenter=0,title='',description='',upload_id=NULL,started_at=NULL WHERE user_id IN (SELECT id FROM users WHERE is_admin=1)");
    if ($factoryReset) query("UPDATE settings SET setting_value='' WHERE setting_key='registration_pin_hash'");
    if ($factoryReset) query("DELETE FROM settings WHERE setting_key='certificate_president2_name'");
    query("DELETE FROM settings WHERE setting_key='moderator_election'");
    query("UPDATE settings SET setting_value='0' WHERE setting_key='test_evening'");
    query("UPDATE settings SET setting_value='1' WHERE setting_key IN ('presentation_profiles_open','presentation_uploads_open','questions_open','bingo_open')");
    query("DELETE FROM settings WHERE setting_key IN ('ceremony','ceremony_results')");
    query('UPDATE event SET registration_open=0,revealed=0,current_id=NULL,generation=generation+1 WHERE id=1');
    foreach (default_pools() as $kind => $terms) query('UPDATE pools SET terms=? WHERE kind=?', [encode($terms), $kind]);
}
