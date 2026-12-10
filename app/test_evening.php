<?php
declare(strict_types=1);

/** Fictional rehearsal material. Never copies any real participant's words or ratings. */
function test_presentations(): array
{
    return [
        [
            'name' => 'Fabian · Demo', 'words' => ['Taschenlampe', 'Heißluftfritteuse', 'Milchschaum'],
            'title' => 'Tauben sind das WLAN der Regierung',
            'paragraphs' => [
                'Warum sitzen Tauben immer dort, wo auch unser Handy Empfang hat? Die Regierung nennt das Zufall. Ich nenne es ein flächendeckendes Netzwerk. Ihre kleinen Schritte auf dem Bahnsteig sind ein verschlüsseltes Übertragungsprotokoll.',
                'Meine Beweise sind eindeutig: Mit einer Taschenlampe habe ich eine Taube angeleuchtet. Sie hat den Kopf gedreht. Ein klarer Verbindungsaufbau! Im nächsten Experiment stand eine Heißluftfritteuse am Fenster. Sofort landeten zwei weitere Tauben – offenbar wegen der Funkstörung.',
                'Der Mainstream schweigt. Doch die kreisförmigen Muster in meinem Milchschaum entsprechen exakt den Flugbahnen über dem Marktplatz. Wer jetzt noch ohne Aluhut Kaffee trinkt, hat das System nicht verstanden.',
            ],
            'question' => 'Warum gibt es dann auch Tauben an Orten ohne Handyempfang?',
            'answer' => 'Das sind mobile Wartungseinheiten. Gerade dort, wo das Netz fehlt, wird besonders intensiv an seiner Vertuschung gearbeitet.',
        ],
        [
            'name' => 'Mira · Demo', 'words' => ['Gummiente', 'Büroklammer', 'Käsewürfel'],
            'title' => 'Der Montag wird heimlich verlängert',
            'paragraphs' => [
                'Montage fühlen sich nicht nur länger an. Eine Elite von Kalenderherstellern fügt jede Woche heimlich 37 Minuten hinzu. Die Satelliten stellen unsere Uhren um, während wir unsere erste Besprechung beginnen.',
                'Zur Überwachung meines Schreibtischs habe ich eine Gummiente neben den Bildschirm gesetzt. Nach der dritten Videokonferenz war ihr Blick deutlich erschöpfter. Gleichzeitig lag eine Büroklammer drei Millimeter weiter links. Das ist kein Zufall, sondern Zeitverschiebung.',
                'Der entscheidende Beweis kommt aus der Küche: Ein Käsewürfel, den ich morgens liegen lasse, ist montags viel trockener als dienstags. Die Wahrheit liegt auf dem Teller. Der Geheimbund nennt das Raumtemperatur – eine erstaunlich bequeme Erklärung.',
            ],
            'question' => 'Könnte sich der Montag einfach nur anstrengender anfühlen?',
            'answer' => 'Genau darauf setzt die Manipulation. Müdigkeit ist die perfekte Tarnung für zusätzliche Minuten. Mein Kalender hat dazu bisher jede Stellungnahme verweigert.',
        ],
        [
            'name' => 'Jonas · Demo', 'words' => ['Rolltreppe', 'Dosenöffner', 'Wackelpudding'],
            'title' => 'Supermärkte trainieren uns für die Raumfahrt',
            'paragraphs' => [
                'Jeder Einkauf ist ein geheimes Astronautentraining. Die Rolltreppe prüft unser Gleichgewicht, die Warteschlange unsere Geduld und der ständig umgeräumte Laden unsere Orientierung. Alles Teil eines größeren Experiments.',
                'Ein Dosenöffner ist in Wahrheit ein standardisiertes Werkzeug für Raumstationen. Warum verkauft ihn fast jeder Supermarkt? Weil die Regierung möchte, dass wir jederzeit startbereit sind. Die Beweise stehen zwischen Nudeln und Konserven.',
                'Besonders verdächtig ist Wackelpudding. Seine Bewegung simuliert Schwerelosigkeit. Wer ihn unfallfrei nach Hause bringt, hat die erste Prüfung bestanden. Die neue Weltordnung beginnt also nicht im Weltall, sondern an Kasse drei.',
            ],
            'question' => 'Warum darf man dann ohne Einkauf wieder gehen?',
            'answer' => 'Das ist der Abbruchtest. Für eine Weltraummission muss man schließlich auch wissen, wer rechtzeitig umkehrt. Selbst ein leerer Einkaufswagen liefert wertvolle Daten.',
        ],
        [
            'name' => 'Lea · Demo', 'words' => ['Staubsauger', 'Badehose', 'Zahnbürste'],
            'title' => 'Zimmerpflanzen schreiben unsere Einkaufslisten',
            'paragraphs' => [
                'Seit mein Kaktus am Küchenfenster steht, kaufe ich mehr Wasser. Zufall? Die Pflanzen betreiben längst Gedankenkontrolle. Ihre Blätter sind Antennen, und wir halten das für Dekoration.',
                'Mein Staubsauger fährt regelmäßig um den Blumentopf herum. Offenbar respektiert auch die Technik die Befehlskette. Als ich eine Badehose zum Trocknen danebenlegte, wuchs ein neues Blatt. Eine eindeutige Bestellung für den nächsten Urlaub.',
                'Sogar meine Zahnbürste steht inzwischen näher am Fenster. Alles richtet sich nach dem Licht – und damit nach den Pflanzen. Der Mainstream nennt das Photosynthese. Ich nenne es einen sehr gut getarnten Geheimplan.',
            ],
            'question' => 'Wie erklären Sie dann künstliche Zimmerpflanzen?',
            'answer' => 'Das sind die Beobachter der Gegenseite. Dass sie niemals gegossen werden müssen, macht sie für langfristige Überwachung besonders geeignet.',
        ],
    ];
}

/** Called only while the event transaction is locked and after admin authorization. */
function start_test_evening(): void
{
    $event = current_event();
    if (test_evening_active()) fail(409, 'Der Testabend läuft bereits. Zum erneuten Start zuerst den Abend zurücksetzen.');
    if (query('SELECT COUNT(*) FROM users WHERE is_admin=0')->fetchColumn() || $event['revealed'] || $event['current_id'] !== null) {
        fail(409, 'Für den Testabend muss der Abend leer sein. Setze den bisherigen Abend zuerst über das Admin-Menü zurück.');
    }
    if (registration_pin_hash() === '') fail(409, 'Lege zuerst einen vierstelligen Registrierungscode fest.');
    $people = test_presentations();
    $ids = [];
    foreach ($people as $i => $person) {
        if (query('SELECT id FROM users WHERE name_key=?', [norm($person['name'])])->fetchColumn()) fail(409, 'Ein vorhandener Admin-Zugang verwendet einen Demo-Namen. Bitte verwende einen anderen Admin-Namen für diesen Test.');
        $id = bin2hex(random_bytes(16));
        $ids[] = $id;
        // These are sample records, never login accounts. No shared/default credential exists.
        query('INSERT INTO users (id,name,name_key,password_hash,is_admin,words,bingo,marked,presented) VALUES (?,?,?,?,0,?,?,?,?)', [
            $id, $person['name'], norm($person['name']), '!disabled-test-account', encode($person['words']),
            encode(sample(default_pools()['bingo'], 16)), encode($i === 0 ? [0,1,2,3] : [0,5,10]), $i < 3 ? 1 : 0,
        ]);
        create_account_metadata($id, false);
        query('INSERT INTO presentation_profiles (user_id,is_presenter,title,description) VALUES (?,1,?,?)', [$id, $person['title'], 'Fiktiver Beispielvortrag für den Testabend.']);
        query('INSERT INTO test_talks (user_id,title,content,question,answer) VALUES (?,?,?,?,?)', [
            $id, $person['title'], encode($person['paragraphs']), $person['question'], $person['answer'],
        ]);
    }
    // Nine example ratings and word guesses make the final reveal immediately meaningful.
    foreach ($ids as $reviewer => $reviewerId) {
        for ($target = 0; $target < 3; $target++) {
            if ($target === $reviewer) continue;
            query('INSERT INTO ratings (reviewer_id,target_id,scores,guesses) VALUES (?,?,?,?)', [
                $reviewerId, $ids[$target], encode([6 + ($reviewer + $target) % 5, 7 + $reviewer % 4, 6 + $target]),
                encode([$people[$target]['words'][0], $reviewer % 2 ? $people[$target]['words'][1] : 'Kartoffel', 'Kieselstein']),
            ]);
        }
    }
    query("UPDATE settings SET setting_value='1' WHERE setting_key='test_evening'");
    // Sample ratings remain available, but even a demo talk needs a real elected moderator.
    query('UPDATE event SET registration_open=1,current_id=NULL,generation=generation+1 WHERE id=1');
}
