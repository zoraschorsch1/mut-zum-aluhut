const {VoiceRecorder,playbackLevel}=await import(document.querySelector('meta[name="voice-recorder-src"]').content);
const voiceScreen=document.createElement('section');voiceScreen.className='voice-setup';voiceScreen.hidden=true;document.body.append(voiceScreen);
let voiceLimit=5;
let voiceRecorder=null,voiceOwner='',voiceChoice='',voiceVersion='',voiceEditing=false,voiceSuccess=false,voiceSaving=false,voiceError='',voicePhase='idle',voiceStatusKey='';
const voiceFile=document.createElement('input');voiceFile.type='file';voiceFile.accept='.wav,.mp3,.m4a,.mp4,.webm,.ogg,audio/wav,audio/mpeg,audio/mp4,audio/webm,audio/ogg';voiceFile.className='voice-file';voiceFile.id='voice-file';voiceFile.setAttribute('aria-label','Kurze Audiodatei auswählen');document.body.append(voiceFile);
const questionColors={black:'Schwarz',red:'Rot',green:'Grün',white:'Weiß',yellow:'Gelb',blue:'Blau'};
let drawingColor='red',activeStroke=null,questionUiKey='',questionError='';
const root = document.querySelector('#app');
const modal = document.querySelector('#modal');
const questionAudio={context:null,gain:null,clipGain:null,clipLevel:1,normalized:true,enabled:false,muted:false,volume:0.7,owner:null,generation:null,runId:null,sequence:null,queue:[],source:null,loading:false,token:0,cache:new Map(),sounds:[],lastVersion:null,error:''};
// Saved personal recordings must survive polling and remain independent of TV audio.
const ownPlayback={audio:null,key:null,status:''};
const soundPicker=document.createElement('input');
soundPicker.type='file';soundPicker.id='question-sound-file';soundPicker.accept='.mp3,.wav,audio/mpeg,audio/wav,audio/x-wav';soundPicker.className='presentation-file-input';soundPicker.tabIndex=-1;soundPicker.setAttribute('aria-label','MP3- oder WAV-Sound auswählen');document.body.append(soundPicker);
const soundPanel=document.createElement('aside');soundPanel.className='stage-audio-controls';soundPanel.hidden=true;
soundPanel.innerHTML='<details open><summary>Bühnenton · <span data-audio-state>Aus</span></summary><div class="stage-audio-buttons"><button type="button" class="secondary" data-audio-enable>Sounds aktivieren</button><button type="button" class="text-button" data-audio-mute disabled>Stummschalten</button><button type="button" class="text-button" data-audio-test disabled>Testsound</button></div><label>Lautstärke <input data-audio-volume type="range" min="0" max="100" value="70" aria-label="Lautstärke der Zwischenfragen-Sounds"></label><label class="sound-enabled-toggle"><input type="checkbox" data-audio-normalize checked>Lautstärke angleichen</label><p data-audio-feedback role="status">Einmal hier aktivieren, damit der Browser Sounds abspielen darf.</p></details>';
document.body.append(soundPanel);
// Independent of polling renders: keep close/focus controls and the loaded slide stable.
const landscapeDialog = document.createElement('dialog');
landscapeDialog.id = 'landscape-view';
landscapeDialog.className = 'landscape-view';
landscapeDialog.setAttribute('aria-label', 'Live-Vortrag im Querformat');
document.body.append(landscapeDialog);
let landscapeOwner = null, landscapeSlideKey = '', landscapeScroll = 0;
landscapeDialog.addEventListener('click', event => {
  if (event.target.closest('[data-landscape-close]')) landscapeDialog.close();
});
landscapeDialog.addEventListener('close', () => {
  document.body.classList.remove('landscape-open');
  landscapeDialog.replaceChildren();landscapeOwner=null;landscapeSlideKey='';questionUiKey='';activeStroke=null;
  window.scrollTo({top:landscapeScroll,behavior:'instant'});
  root.querySelector('[data-action="landscape-open"]')?.focus({preventScroll:true});
});
// Keep the native picker outside the polling-rendered app tree. Its DOM node
// must survive while iOS displays its document sheet and returns the selection.
const presentationFileInput = document.createElement('input');
presentationFileInput.type = 'file';
presentationFileInput.accept = '.pdf,application/pdf';
presentationFileInput.id = 'presentation-file';
presentationFileInput.name = 'deck';
presentationFileInput.setAttribute('form', 'upload-form');
presentationFileInput.setAttribute('aria-label', 'PDF- oder PowerPoint-Datei auswählen');
presentationFileInput.className = 'presentation-file-input';
presentationFileInput.tabIndex = -1;
document.body.append(presentationFileInput);
let presentationFileOwner = null;
let state, tab = 'home', selectedId = null, authStep = 'name', authName = '', showWords = false;
let dirty = false, busy = false, refreshing = false, lastSnapshot = '', toastTimer;
let poolDrafts = {}, mutationRevision = 0;
const bingoSwitch={pending:false,started:0,until:0};
let selectedUserId = null, userFilter = 'all';
// Keep old bookmarks working, with one canonical screen for the whole evening.
function normalizeStageHash() {
  if (location.hash === '#wahl') history.replaceState(history.state, '', '#buehne');
}
normalizeStageHash();
const stageMode = location.hash === '#buehne';
window.addEventListener('hashchange', () => {
  normalizeStageHash();
  // Only explicit navigation between app and TV changes the API projection.
  if ((location.hash === '#buehne') !== stageMode) location.reload();
});
let ceremonyKind = null;
const animatedAwards = new Set();
const viewingChoices = new Map();
let remoteOverview = false;
let serverClock = {epoch:Date.now(), mono:performance.now(), sample:0};
const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons = {
  hat: '<path d="m4 16 8-12 8 12-8-3z"/><path d="m4 16 8 4 8-4"/>',
  home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
  words: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
  cup: '<path d="M7 3h10v7a5 5 0 0 1-10 0zM7 5H3v3a4 4 0 0 0 4 4M17 5h4v3a4 4 0 0 1-4 4M12 15v6M8 21h8"/>',
  exit: '<path d="M9 4H4v16h5M13 8l4 4-4 4M8 12h13"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chevron: '<path d="M12 5v14M5 12h14"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  left: '<path d="m10 5-7 7 7 7M3 12h18"/>',
  right: '<path d="m14 5 7 7-7 7M21 12H3"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.hat}</svg>`;
const button = (text, action, cls = 'primary', extra = '') => `<button class="${cls}" data-action="${action}" ${extra}>${text}</button>`;
const passwordRequirements = '8–128 Zeichen, mindestens ein Großbuchstabe, ein Kleinbuchstabe, eine Ziffer und ein Sonderzeichen (z. B. !, ? oder #). Leerzeichen zählen nicht als Sonderzeichen.';
const passwordHint = id => `<p id="${id}" class="muted">${passwordRequirements}</p>`;
let passwordFieldId = 0;
function addPasswordToggles(container) {
  container.querySelectorAll('input[type="password"]').forEach(input => {
    if (input.closest('.password-field')) return;
    const label = input.closest('label');
    if (!label) return;
    input.id ||= `password-field-${++passwordFieldId}`;
    const wrapper = document.createElement('div');
    wrapper.className = 'password-field';
    label.before(wrapper); wrapper.append(label);
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'text-button password-toggle';
    toggle.textContent = 'Kennwort anzeigen';
    toggle.setAttribute('aria-controls', input.id);
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', event => {
      event.stopPropagation();
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      toggle.textContent = visible ? 'Kennwort verbergen' : 'Kennwort anzeigen';
      toggle.setAttribute('aria-pressed', String(visible));
    });
    wrapper.append(toggle);
  });
}
function newPasswordError(value) {
  if ([...value].length < 8 || [...value].length > 128) return 'Das Kennwort braucht 8 bis 128 Zeichen. Eine lange Passphrase ist ideal.';
  if (!/\p{Lu}/u.test(value) || !/\p{Ll}/u.test(value) || !/\p{Nd}/u.test(value) || !/[\p{P}\p{S}]/u.test(value)) return passwordRequirements;
  return null;
}
function toast(message, error = false) {
  // A modal lives in the browser's top layer; a page toast is hidden behind it.
  if (error && modal.open) {
    const feedback = modal.querySelector('[data-dialog-error]');
    feedback.textContent = message;
    feedback.hidden = false;
    feedback.focus();
    return;
  }
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.className = `visible ${error ? 'error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = '', 4500);
}
async function api(action = 'state', body) {
  const requestStarted = performance.now();
  const response = await fetch(`api.php?action=${encodeURIComponent(action)}${stageMode ? '&view=stage' : ''}`, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : {'Content-Type': 'application/json', 'X-CSRF-Token': state?.csrf || ''},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try { data = await response.json(); } catch { throw new Error('Der Server antwortet gerade nicht. Bitte versuche es erneut.'); }
  if (!response.ok) {
    const error = new Error(data.error || 'Die Anfrage ist fehlgeschlagen.');
    error.status = response.status;
    error.sessionExpired = data.sessionExpired;
    throw error;
  }
  const sample = Number(response.headers.get('X-Server-Time-Ms'));
  if (sample > 0 && sample >= serverClock.sample) {
    const mono=performance.now();
    serverClock={epoch:sample+Math.min((mono-requestStarted)/2,1000),mono,sample};
  }
  return data;
}
async function mutate(action, body, message, after) {
  if (busy) return;
  busy = true;
  mutationRevision++;
  document.body.classList.add('saving');
  try {
    state = await api(action, body);
    lastSnapshot = JSON.stringify(state);
    dirty = false;
    if (after) after();
    modal.close();
    render();
    if (['login', 'register', 'setup', 'logout', 'reset', 'factory-reset', 'reveal', 'test-evening'].includes(action)) window.scrollTo({top:0});
    if (message) toast(message);
  } catch (error) {
    if ((error.status === 401 && state?.me) || error.sessionExpired) {
      const previousName = state.me?.name || '';
      try {
        state = await api();
        if (!state.me) {
          dirty = false; poolDrafts = {}; showWords = false;
          authName = previousName; authStep = 'login';
          modal.close(); render();
        }
      } catch { /* Preserve the current screen if reconnection fails. */ }
      toast('Deine Sitzung ist abgelaufen. Bitte melde dich erneut an; gespeicherte Daten bleiben erhalten.', true);
    } else toast(error.message, true);
  }
  finally { busy = false; document.body.classList.remove('saving'); }
}
function brand() { return `<div class="brand"><span class="brand-icon">${icon('hat')}</span><div>Mut zum Aluhut<small>DER THEORIEABEND</small></div></div>`; }
function header() {
  return `<header class="topbar">${brand()}${state.me ? `<button class="icon-button" data-action="logout" aria-label="Abmelden" title="Abmelden">${icon('exit')}</button>` : '<span class="tiny-label">NUR FÜR EINGEWEIHTE</span>'}</header>${state.event.testEvening ? '<aside class="test-banner"><strong>TESTABEND</strong><span>Gemeinsam ausprobieren · mit Beispieldaten</span></aside>' : ''}`;
}
function badge(text, type = '') { return `<span class="badge ${type}">${e(text)}</span>`; }
function intro(kicker, title, subtitle = '') { return `<div class="page-intro"><p class="eyebrow">${e(kicker)}</p><h1>${e(title)}</h1>${subtitle ? `<p>${e(subtitle)}</p>` : ''}</div>`; }
function empty(title, description, name = 'mic') { return `<div class="empty"><span class="empty-icon">${icon(name)}</span><h3>${e(title)}</h3><p>${e(description)}</p></div>`; }
function auth() {
  const setup = state.setupNeeded;
  return `<div class="auth-shell">${header()}<main class="auth-main">
    <div class="auth-art" aria-hidden="true"><span class="hat-art">${icon('hat')}</span><span class="art-caption">PERSÖNLICHE AKTE<br>NUR FÜR EINGEWEIHTE</span><span class="art-stamp">STRENG<br>GEHEIM</span></div>
    <p class="eyebrow">EIN ABEND. VIELE FRAGEN.</p><h1>Traue niemandem.<br><span>Außer deinem Aluhut.</span></h1>
    <p class="lead">Drei geheime Wörter. Deine steilste Theorie.<br>Und ein Publikum, das alles hinterfragt.</p>
    <section class="card auth-card">
      ${setup ? `<h2>Die Zentrale einrichten</h2><p>Lege deinen Admin-Zugang an. Danach kannst du die Anmeldung für alle öffnen.</p>
      <form id="setup-form"><label>Admin-Name<input name="name" autocomplete="username" minlength="2" maxlength="40" required placeholder="Dein Name"></label><label>Kennwort<input name="password" type="password" autocomplete="new-password" maxlength="256" required aria-describedby="setup-password-hint" placeholder="8–128 Zeichen"></label>${passwordHint('setup-password-hint')}<label>Kennwort wiederholen<input name="repeat" type="password" autocomplete="new-password" maxlength="256" required></label>${state.localSetup ? '' : '<label>Einrichtungsschlüssel<input name="setupToken" type="password" autocomplete="off" required></label>'}<button class="primary full">Admin-Zugang erstellen</button></form>` :
      `<div class="section-heading"><h2>${authStep === 'name' ? 'Bist du eingeweiht?' : authStep === 'register' ? 'Deine erste Anmeldung' : 'Willkommen zurück'}</h2>${badge(state.event.registrationOpen ? 'Anmeldung offen' : 'Anmeldung zu', state.event.registrationOpen ? 'green' : '')}</div>
      ${authStep === 'name' ? `<p>Gib deinen Namen ein. Wir schauen, ob deine Akte schon existiert.</p><form id="name-form"><label>Dein Name<input name="name" value="${e(authName)}" autocomplete="username" required minlength="2" maxlength="40" placeholder="Wie heißt du?"></label><button class="primary full">Weiter</button></form>` :
      `<p>${authStep === 'register' ? `Der Name <strong>${e(authName)}</strong> ist noch frei. Lege dein Kennwort und deine Teilnahmeart fest. Wenn du präsentierst, erhältst du sofort drei geheime Wörter.` : `Für <strong>${e(authName)}</strong> gibt es bereits einen Zugang. Melde dich mit deinem Kennwort an.`}</p>
      <form id="auth-form"><input type="hidden" name="name" value="${e(authName)}"><label>Kennwort<input name="password" type="password" autocomplete="${authStep === 'register' ? 'new-password' : 'current-password'}" required maxlength="256" ${authStep === 'register' ? 'aria-describedby="register-password-hint"' : ''} placeholder="Dein Kennwort"></label>${authStep === 'register' ? passwordHint('register-password-hint') : ''}${authStep === 'register' ? '<label>Kennwort wiederholen<input name="repeat" type="password" autocomplete="new-password" required maxlength="256"></label><label>Registrierungscode<input name="registrationPin" type="text" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" required placeholder="4 Ziffern" aria-describedby="pin-hint"></label><p id="pin-hint">Den vierstelligen Code bekommst du vom Admin.</p><label>Hältst du einen Vortrag?<select name="isPresenter" required><option value="">Bitte auswählen</option><option value="yes">Ja, ich präsentiere</option><option value="no">Nein, ich bin im Publikum</option></select></label><p>Alle können Vorträge bewerten, Wörter raten und Bingo spielen.</p>' : ''}<button class="primary full">${authStep === 'register' ? 'Zugang anlegen' : 'Anmelden'}</button></form>${button('Anderen Namen verwenden', 'other-name', 'text-button full')}`}`}
    </section><p class="auth-foot">${icon('words')} Deine Wörter bleiben bis zur Auflösung geheim.</p>
  </main><footer class="auth-footer">Ein bisschen Skepsis. Sehr viel Spaß.</footer></div>`;
}
function navigation() {
  const items = state.me.admin ? [['admin','settings','Steuerung'],['pools','words','Begriffe'],['users','home','Benutzer']] : [['home','home','Abend'],['profile','words','Profil'],['talks','mic','Vorträge'],...(state.event.bingoOpen?[['bingo','grid','Bingo']]:[])];
  if (state.event.revealed) items.push(['results','cup','Ergebnis']);
  return `<nav class="bottom-nav" aria-label="Hauptnavigation">${items.map(([id, name, label]) => `<button data-tab="${id}" ${tab === id ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></button>`).join('')}</nav>`;
}
function updateBingoSwitchButton(){
  const control=root.querySelector('[data-action="toggle-bingo"]');if(!control)return;
  const remaining=Math.max(0,Math.ceil((bingoSwitch.until-performance.now())/1000));
  const label=state.event.bingoOpen?'Sperren':'Erlauben';
  control.disabled=busy||bingoSwitch.pending||remaining>0;
  control.setAttribute('aria-busy',String(bingoSwitch.pending));
  const text=bingoSwitch.pending?`Wird gespeichert … ${Math.floor((performance.now()-bingoSwitch.started)/1000)} s`:remaining?`${label} · noch ${remaining} s`:label;
  if(control.textContent!==text)control.textContent=text;
}
async function toggleBingo(){
  if(busy||bingoSwitch.pending||performance.now()<bingoSwitch.until)return;
  bingoSwitch.started=performance.now();bingoSwitch.until=bingoSwitch.started+3000;bingoSwitch.pending=true;
  updateBingoSwitchButton();
  try{await mutate('bingo-settings',{open:!state.event.bingoOpen},'Bingo-Freigabe aktualisiert.');}
  finally{bingoSwitch.pending=false;updateBingoSwitchButton();}
}
function activeTalk() { return state.participants.find(p => p.id === state.event.currentId); }
function testPresentation(p) {
  if (!p?.testTalk) return '';
  const talk = p.testTalk;
  return `<section class="card test-presentation"><p class="eyebrow">FIKTIVER BEISPIELVORTRAG</p><h2>${e(talk.title)}</h2><details><summary>Kurzvortrag & Fragerunde lesen</summary><div class="test-script">${talk.paragraphs.map(text=>`<p>${e(text)}</p>`).join('')}<h3>Beispiel-Fragerunde</h3><p><strong>Publikum:</strong> ${e(talk.question)}</p><p><strong>${e(p.name)}:</strong> ${e(talk.answer)}</p></div></details><p class="muted">Lies den Vortrag, bewerte ihn und tippe seine drei versteckten Wörter. Die Auflösung gibt der Admin am Ende frei.</p></section>`;
}
function home() {
  const active = activeTalk();
  const ready = state.participants.filter(p => p.presented && p.id !== state.me.id);
  const voted = state.ratings.filter(r => r.scores).length;
  return `<div class="page-intro dossier-intro"><p class="eyebrow">PERSÖNLICHE AUSGABE</p><h1>Die Lage ist verdächtig.</h1><span class="dossier-stamp" aria-hidden="true">STRENG<br>GEHEIM</span><p>Guten Abend, ${e(state.me.name)}. Deine Ermittlungen beginnen hier.</p></div>
    <section class="feature-card">
      <span class="file-tab">${state.event.revealed ? 'ABSCHLUSSBERICHT' : 'VORTRAGSAKTE'}</span>
      <div class="section-heading">${badge(state.event.revealed ? 'Akte geschlossen' : active ? 'Jetzt am Mikrofon' : 'Vor dem großen Auftritt', 'dark')}<span class="feature-symbol">${icon(state.event.revealed ? 'cup' : 'mic')}</span></div>
      <h2>${state.event.revealed ? (state.ceremony?.complete ? 'Die Wahrheit ist raus.' : 'Das Podest wartet.') : active ? e(active.name) + ' präsentiert.' : 'Die Wahrheit muss noch kurz warten.'}</h2>
      ${active?.testTalk && !state.event.revealed ? `<p class="test-title">${e(active.testTalk.title)}</p>` : ''}
      <p>${state.event.revealed ? (state.ceremony?.complete ? 'Alle Wörter sind aufgedeckt. Zeit für die Ergebnisse.' : 'Die Bewertungen sind geschlossen. Der Admin enthüllt jetzt die Plätze – einen nach dem anderen.') : active?.id === state.me.id ? 'Deine Bühne. Deine Theorie. Du hast 3–5 Minuten.' : active ? 'Hör genau hin. Drei Wörter sind nicht ganz zufällig dabei.' : 'Bereite deine Theorie vor. Hier siehst du, wenn der erste Vortrag startet.'}</p>
      ${!state.event.revealed && active ? '<div class="file-meta"><span>3 WÖRTER VERSTECKT</span><span>3–5 MINUTEN</span></div>' : ''}
      ${state.event.revealed ? button('Ergebnisse ansehen', 'results', 'ink') : active && active.id !== state.me.id ? button('Vortrag bewerten', 'rate-current', 'ink full') : button(active?.id === state.me.id ? 'Folien steuern' : 'Mein Profil & Vortrag', active?.id === state.me.id ? 'rate-current' : 'profile', 'ink full')}
    </section>
    <div class="stat-row ${state.event.bingoOpen?'':'without-bingo'}"><div><strong>${state.participants.length}</strong><span>Eingeweihte</span></div><div><strong>${voted}<small> / ${ready.length}</small></strong><span>Vorträge bewertet</span></div>${state.event.bingoOpen?`<div><strong>${state.me.marked.length}<small> / 16</small></strong><span>Bingo-Felder</span></div>`:''}</div>
    <div class="section-heading"><h2>Dein Abend</h2><span class="muted">Alles an einem Ort</span></div>
    <button class="menu-card" data-tab="profile"><span class="tile-icon">${icon('words')}</span><span><strong>Deine persönliche Akte.</strong><small>${state.me.presentation.isPresenter ? 'Wörter, Vortragsprofil und Präsentation.' : 'Du bist im Publikum und spielst überall mit.'}</small></span>${icon('chevron')}</button>
    ${state.event.bingoOpen?`<button class="menu-card" data-tab="bingo"><span class="tile-icon violet">${icon('grid')}</span><span><strong>Zufall? Wohl kaum.</strong><small>Dein Bingo läuft den ganzen Abend.</small></span>${icon('chevron')}</button>`:''}
    <aside class="note"><span>${icon('hat')}</span><p><strong>Die einzige Pflicht: der Aluhut.</strong><br>3–5 Minuten präsentieren, Fragen verteidigen und überzeugend bleiben.</p></aside>`;
}
function words() {
  if (!state.me.presentation.isPresenter) return empty('Du bist im Publikum', `Du kannst alle anderen Vorträge bewerten und Wörter raten${state.event.bingoOpen?' sowie Bingo spielen':''}. Deine Teilnahmeart änderst du im Profil.`);
  return `${intro('NUR FÜR DEINE AUGEN', 'Deine geheime Mission.', 'Baue diese drei Wörter möglichst unauffällig in deine Präsentation ein.')}
    <div class="section-heading">${badge('Persönliche Zuteilung', 'green')}${button(showWords ? 'Verbergen' : 'Wörter aufdecken', 'toggle-words', 'text-button')}</div>
    <div class="word-stack">${state.me.words.map((word, i) => `<article class="word-card"><span class="eyebrow">GEHEIMWORT ${i + 1}</span><strong>${showWords ? e(word) : '••••••••'}</strong><span class="word-seal">${icon('words')}</span></article>`).join('')}</div>
    <aside class="note">${icon('words')}<p>Diese Wörter gehören fest zu dir. Du kannst sie nach jeder Anmeldung hier wieder aufrufen.</p></aside>
    <section class="card"><h2>So bleibt es unauffällig</h2><p>Verpacke die Wörter in deiner Theorie, einem Beispiel oder einer gewagten Statistik. Das Publikum tippt später, welche drei es waren.</p><p class="muted">Die Reihenfolge spielt keine Rolle.</p></section>`;
}
function talks() {
  if (ownRemoteActive()) return `<div data-live-panel>${livePanel(true)}</div>${button('Alle Vorträge ansehen','back-talks','text-button full')}`;
  if (selectedId) return rating();
  const participants = state.participants.filter(p=>p.isPresenter).sort((a,b) => Number(b.id === state.event.currentId) - Number(a.id === state.event.currentId) || Number(b.presented) - Number(a.presented));
  return `${intro('DIE BÜHNE IST FREI', 'Große Theorien.', state.event.revealed ? 'Die Bewertungen sind abgeschlossen. Titel und Beschreibungen kannst du weiterhin nachlesen.' : 'Lies schon vor dem Abend die Themen und Beschreibungen der anderen, damit ihr unterschiedliche Theorien vorbereitet. Bewerten und Wörter raten kannst du nach Freigabe des jeweiligen Vortrags.')}
    ${participants.length ? `<div class="talk-list">${participants.map(p => {
      const own = p.id === state.me.id, current = p.id === state.event.currentId;
      const saved = state.ratings.find(r => r.targetId === p.id);
      return `<button class="talk-card ${current ? 'current' : ''}" data-talk="${p.id}"><span class="avatar">${e(p.name.slice(0,1).toUpperCase())}</span><span class="talk-info"><strong>${e(p.name)}${own ? ' (du)' : ''}</strong><small>${e(p.title || 'Thema noch nicht eingetragen')}</small><small>${current ? 'Jetzt am Mikrofon' : !p.presented ? 'Thema ansehen · noch nicht gestartet' : own ? 'Dein eigener Vortrag' : saved?.scores ? 'Bewertung gespeichert' : saved ? 'Worttipps gespeichert' : 'Deine Bewertung fehlt noch'}</small></span>${current ? badge('LIVE','green') : saved?.scores ? icon('check') : icon('chevron')}</button>`;
    }).join('')}</div>` : empty('Noch keine Vorträge', 'Sobald sich die ersten Gäste angemeldet haben, findest du sie hier.')}
    <aside class="note">${icon('words')}<p>Ob deine Worttipps richtig sind, erfährst du erst bei der gemeinsamen Auflösung.</p></aside>`;
}
const categories = [['Glaubhaftigkeit', 'Wie überzeugend war die Theorie?'], ['Präsentation', 'Wie gut war der Auftritt?'], ['Fragerunde', 'Wie souverän wurden Fragen beantwortet?']];
function talkSummary(p) {
  return `<section class="card talk-summary"><h2>${e(p.title || 'Thema noch nicht eingetragen')}</h2><p class="talk-description">${e(p.description || 'Noch keine Beschreibung hinterlegt.')}</p></section>`;
}
function rating() {
  const p = state.participants.find(p => p.id === selectedId);
  if (!p || !p.isPresenter) { selectedId = null; return talks(); }
  if (p.id === state.me.id && p.id === state.event.currentId) return `<div data-live-panel>${livePanel(true)}</div>${button('Alle Vorträge ansehen','back-talks','text-button full')}`;
  if (!p.presented || p.id === state.me.id) return `${button('Zur Vortragsübersicht','back-talks','text-button back')}${intro('DAS THEMA',p.name,'Titel und Beschreibung zur Vorbereitung auf den Abend.')}${talkSummary(p)}<aside class="note"><p>${p.id === state.me.id?'Das ist dein eigener Vortrag. Du kannst ihn nicht selbst bewerten.':state.event.revealed?'Dieser Vortrag wurde nicht freigegeben. Der Abend ist abgeschlossen.':'Bewertung und Worttipps werden verfügbar, sobald der Admin diesen Vortrag startet.'}</p></aside>`;
  const saved = state.ratings.find(r => r.targetId === p.id);
  const closed = state.event.revealed;
  return `${button('Zur Vortragsübersicht', 'back-talks', 'text-button back')}${intro(p.id === state.event.currentId ? 'JETZT AM MIKROFON' : 'DEINE EINSCHÄTZUNG', p.name, closed ? 'Deine gespeicherten Angaben. Der Abend ist abgeschlossen.' : '0 = gar nicht überzeugend · 10 = absolut überzeugend')}
    ${talkSummary(p)}${testPresentation(p)}
    <form id="rating-form"><div class="rating-sections">${categories.map(([title, sub], i) => `<fieldset class="card score-card" ${closed ? 'disabled' : ''}><legend>${e(title)}</legend><p>${e(sub)}</p><div class="score-grid">${Array.from({length:11}, (_, n) => `<label class="score-option"><input type="radio" name="score${i}" value="${n}" ${saved?.scores?.[i] === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>`).join('')}</div>
    <section class="card guesses"><span class="tile-icon">${icon('words')}</span><h2>Welche drei Wörter waren es?</h2><p>Drei Vermutungen. Die Reihenfolge ist egal. Du kannst auch zuerst nur deine Worttipps speichern.</p>${[0,1,2].map(i => `<label>Wort ${i+1}<input name="guess${i}" maxlength="80" autocomplete="off" placeholder="Deine Vermutung" value="${e(saved?.guesses?.[i] || '')}" ${closed ? 'disabled' : ''}></label>`).join('')}</section>
    ${closed ? '<div class="notice">Die Auflösung ist freigegeben. Änderungen sind nicht mehr möglich.</div>' : '<div class="save-area"><p id="save-status" class="muted">' + (saved ? 'Deine letzten Angaben sind gespeichert.' : 'Du hast noch nichts gespeichert.') + '</p><button class="primary full">Bewertung & Tipps speichern</button></div>'}</form>`;
}
function winningLines(marked) {
  const lines = [];
  for (let r=0;r<4;r++) lines.push([r*4,r*4+1,r*4+2,r*4+3],[r,r+4,r+8,r+12]);
  lines.push([0,5,10,15],[3,6,9,12]);
  return lines.filter(line => line.every(i => marked.includes(i)));
}
function bingo() {
  if(!state.event.bingoOpen)return empty('Bingo ist ausgeschaltet','Der Admin hat Bingo für diesen Abend gesperrt.');
  const lines = winningLines(state.me.marked), wins = new Set(lines.flat());
  return `${intro('ZUFALL? WOHL KAUM.', 'Verschwörungsbingo.', 'Begriff gehört? Tippe ihn an. Vier in einer Reihe, Spalte oder Diagonale ergeben ein Bingo.')}
    <div class="section-heading">${badge(`${state.me.marked.length} von 16 gehört`, 'green')}<span class="muted">Deine persönliche Karte</span></div>
    ${lines.length ? `<div class="bingo-success" role="status">${icon('cup')}<div><strong>Bingo! Das kann kein Zufall sein.</strong><span>${lines.length} vollständige ${lines.length === 1 ? 'Linie' : 'Linien'} · auf Vertrauensbasis</span></div></div>` : ''}
    <div class="bingo-board">${state.me.bingo.map((term, i) => `<button class="bingo-cell ${state.me.marked.includes(i) ? 'marked' : ''} ${wins.has(i) ? 'winner' : ''}" data-bingo="${i}" aria-pressed="${state.me.marked.includes(i)}" ${state.event.revealed ? 'disabled' : ''}><span>${e(term)}</span>${state.me.marked.includes(i) ? icon('check') : '<span class="cell-dot"></span>'}</button>`).join('')}</div>
    <aside class="note">${icon('grid')}<p>Eine Karte für den ganzen Abend. Noch einmal tippen entfernt die Markierung. Dein Fortschritt wird sofort gespeichert.</p></aside>${state.event.revealed ? '<div class="notice">Der Abend ist abgeschlossen. Deine Karte bleibt zum Nachschauen erhalten.</div>' : ''}`;
}
function pizzaForm(required=false) {
  const order=state.pizza?.order;
  return `<section class="card pizza-card" aria-labelledby="pizza-title">
    <div class="pizza-kicker"><span class="eyebrow">SONDERAUFTRAG · ABENDVERSORGUNG</span>${badge(required?'Dein Wunsch fehlt noch':'Bestellung offen','green')}</div>
    <div class="pizza-heading"><div><h1 id="pizza-title">Erst die Pizza.<br><em>Dann die Theorie.</em></h1><p>${required?`Hey ${e(state.me.name)}, bevor es weitergeht: Welche Pizza darf es für dich sein?`:'Du kannst deine Bestellung ändern, solange die Zentrale die Bestellphase offen hält.'}</p></div><div class="pizza-seal" aria-hidden="true">PIZZA<br><span>STATT PANIK</span></div></div>
    <form id="pizza-order-form" data-revision="${order?.revision||0}">
      <fieldset class="pizza-sizes"><legend>01 · Möchtest du mitbestellen?</legend>
        <label><input type="radio" name="size" value="small" required ${order?.size==='small'?'checked':''}><span><strong>Klein</strong><small>Für den kleinen Hunger</small></span></label>
        <label><input type="radio" name="size" value="large" required ${order?.size==='large'?'checked':''}><span><strong>Groß</strong><small>Für große Theorien</small></span></label>
        <label class="pizza-none"><input type="radio" name="size" value="none" required ${order?.size==='none'?'checked':''}><span><strong>Ich möchte nichts bestellen</strong><small>Auch das zählt als Antwort.</small></span></label>
      </fieldset>
      <label class="pizza-wish" ${order?.size==='none'?'hidden':''}>02 · Welche Pizza möchtest du?<input name="wish" maxlength="200" ${order?.size==='none'?'disabled':'required'} value="${e(order?.wish||'')}" placeholder="Zum Beispiel: Margherita, extra Käse" autocomplete="off"><span class="muted">Sorte und Sonderwünsche · maximal 200 Zeichen</span></label>
      <button class="primary full" type="submit">${order?'Antwort aktualisieren':'Antwort speichern & weiter'}</button>
    </form><p class="pizza-footnote">Dein Wunsch geht an die Zentrale. Hier wird nichts bezahlt oder automatisch beim Lieferdienst bestellt.</p>
  </section>`;
}
root.addEventListener('change',event=>{
  if(!event.target.matches('#pizza-order-form [name=size]'))return;
  const form=event.target.form,none=event.target.value==='none',wish=form.elements.wish;
  wish.disabled=none;wish.required=!none;wish.closest('.pizza-wish').hidden=none;
});
function pizzaProfile(){
  if(state.pizza?.enabled)return pizzaForm();
  const order=state.pizza?.order;
  return order?`<section class="card"><p class="eyebrow">DEINE PIZZABESTELLUNG</p><h2>${order.size==='none'?'Ich möchte nichts bestellen':`${order.size==='large'?'Groß':'Klein'} · ${e(order.wish)}`}</h2><p class="muted">Gespeichert. Die Bestellphase ist geschlossen.</p></section>`:'';
}
function pizzaAdmin(){
  const pizza=state.pizza,people=pizza?.people||[],answered=people.filter(p=>p.order),ordered=answered.filter(p=>p.order.size!=='none'),declined=answered.filter(p=>p.order.size==='none'),pending=people.filter(p=>!p.order);
  return `<section class="card pizza-admin" aria-labelledby="pizza-admin-title"><div class="section-heading"><div><p class="eyebrow">VERSORGUNGSZENTRALE</p><h2 id="pizza-admin-title">Pizza bestellen.</h2></div><button type="button" class="pizza-switch ${pizza?.enabled?'is-on':''}" data-pizza-enabled aria-pressed="${!!pizza?.enabled}"><span aria-hidden="true"></span>Bestellphase ${pizza?.enabled?'an':'aus'}</button></div>
    <p>${pizza?.enabled?'Spieler müssen nach der Anmeldung antworten: Pizza auswählen oder „Ich möchte nichts bestellen“. Danach geht die App normal weiter.':'Aktiviere die Bestellphase, um alle Spieler nach ihrem Pizzawunsch zu fragen.'}</p>
    <div class="pizza-stats"><div><strong>${answered.length}<small> / ${people.length}</small></strong><span>Antworten</span></div><div><strong>${pending.length}</strong><span>Antworten fehlen</span></div><div><strong>${ordered.filter(p=>p.order.size==='large').length} / ${ordered.filter(p=>p.order.size==='small').length}</strong><span>Groß / Klein</span></div></div>
    <p class="pizza-totals"><strong>${ordered.length} Pizzen</strong> · ${declined.length} möchten nichts bestellen</p>
    ${pending.length?`<aside class="notice"><strong>Noch offen:</strong> ${pending.map(p=>e(p.name)).join(', ')}</aside>`:''}
    <div class="pizza-order-list">${answered.length?answered.map(p=>`<div class="pizza-order-row"><strong>${e(p.name)}</strong><span class="badge">${p.order.size==='none'?'Keine Pizza':p.order.size==='large'?'Groß':'Klein'}</span><p>${p.order.size==='none'?'Möchte nichts bestellen.':e(p.order.wish)}</p></div>`).join(''):'<p class="muted">Noch keine Antworten. Sobald jemand speichert, erscheint die Antwort hier automatisch.</p>'}</div>
    <p class="pizza-footnote">Ausschalten beendet die Pflichtabfrage und schließt Änderungen. Die Liste bleibt erhalten. Ein Abend-Reset leert sie. Admins und Demo-Konten werden nicht mitgezählt.</p>
  </section>`;
}
root.addEventListener('click',async event=>{
  const button=event.target.closest('[data-pizza-enabled]');if(!button||busy)return;
  const enabled=!!state.pizza?.enabled;
  button.disabled=true;button.textContent='Wird gespeichert …';
  await mutate('pizza-settings',{enabled:!enabled,expectedEnabled:enabled,generation:state.event.generation},enabled?'Pizzabestellung geschlossen.':'Pizzabestellung geöffnet.');
  if(button.isConnected){button.disabled=false;button.textContent=enabled?'Bestellphase an':'Bestellphase aus';}
});
function admin() {
  const active = activeTalk();
  const moderatorChosen = state.election?.status === 'complete' && !!state.election?.winner?.id && !!state.election?.winner?.name;
  return `${intro('HINTER DEN KULISSEN', 'Die Zentrale.', 'Du steuerst den Abend. Alle Handys bleiben auf dem gleichen Stand.')}
    ${pizzaAdmin()}<div class="admin-stats"><div class="card"><strong>${state.participants.length}</strong><span>Gäste</span></div><div class="card"><strong>${state.participants.filter(p=>p.presented).length}</strong><span>Gestartete Vorträge</span></div></div>
    <section class="card"><div class="section-heading"><h2>Registrierung</h2>${badge(state.event.registrationOpen ? 'Offen' : 'Geschlossen', state.event.registrationOpen ? 'green' : '')}</div><p>Neue Gäste brauchen Name, Kennwort und deinen vierstelligen Registrierungscode. Bestehende Zugänge funktionieren weiterhin ohne Code.</p><form id="registration-pin-form"><div class="section-heading"><h3>Registrierungscode</h3>${badge(state.adminSettings.registrationPinConfigured ? 'Code festgelegt' : 'Code fehlt')}</div><p>${state.adminSettings.registrationPinConfigured ? 'Der gespeicherte Code wird nicht angezeigt. Du kannst jederzeit einen neuen festlegen; er gilt sofort für neue Registrierungen.' : 'Lege zuerst einen Code fest und teile ihn mit deinen Gästen. Danach kannst du die Registrierung öffnen.'}</p><label>${state.adminSettings.registrationPinConfigured ? 'Neuer Code' : 'Vierstelliger Code'}<input name="registrationPin" type="text" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" required placeholder="4 Ziffern"></label><button class="primary full">Code speichern</button></form>${button(state.event.registrationOpen ? 'Registrierung schließen' : 'Registrierung öffnen', 'toggle-registration', 'secondary full registration-toggle', state.event.revealed || !state.adminSettings.registrationPinConfigured ? 'disabled' : '')}</section>
    ${electionAdmin()}${testEveningAdmin()}${presentationAccessAdmin()}${soundAdmin()}
    <section class="card"><div class="section-heading"><h2>Aktueller Vortrag</h2>${badge(state.event.revealed ? 'Beendet' : active ? 'Live' : 'Pause', active ? 'green' : '')}</div>${active ? `<div class="active-name">${icon('mic')}<strong>${e(active.name)}</strong></div>` : '<p>Aktuell steht niemand am Mikrofon.</p>'}<form id="present-form"><label>Wer ist als Nächstes dran?<select name="targetId" ${state.event.revealed || !moderatorChosen ? 'disabled' : ''} required><option value="">Person auswählen</option>${state.participants.filter(p=>p.isPresenter).map(p => `<option value="${p.id}" ${p.ready ? '' : 'disabled'}>${e(p.name)}${!p.ready ? ' · Profil/Upload fehlt' : ''}${p.presented ? ' · bereits gestartet' : ''}</option>`).join('')}</select></label><button class="primary full" ${state.event.revealed || !moderatorChosen || !state.participants.length ? 'disabled' : ''}>Vortrag starten</button></form>${!moderatorChosen && !state.event.revealed ? '<p class="notice" role="status">Zuerst die Moderatorwahl starten und abschließen. Auch eine laufende Stichwahl muss entschieden sein, bevor du einen Vortrag freigeben kannst.</p>' : ''}${active ? button('Vortrag beenden / Pause', 'pause', 'text-button full') : ''}<p class="muted">Alle gestarteten Vorträge bleiben bis zur Auflösung bewertbar. Nur Vortragende mit Titel, Beschreibung und fertiger Datei sind startbereit.</p><a class="stage-link" href="./#buehne" target="_blank" rel="noopener">Live-Präsentation auf TV / Bildschirm öffnen ↗</a></section><div data-live-panel>${livePanel(true)}</div>
    ${testPresentation(active)}
    <section class="card"><span class="tile-icon violet">${icon('cup')}</span><h2>Die digitale Siegerehrung</h2><p>Schließt Bewertungen, Worttipps und Bingo. Die Ergebnisse bleiben zunächst geheim. Danach enthüllst du für jedes Ranking Platz 3, 2 und 1.</p>${button(state.event.revealed ? 'Zur Siegerehrung' : 'Abend abschließen & auflösen', state.event.revealed ? 'results' : 'confirm-reveal', 'secondary full')}<a class="stage-link" href="./#buehne" target="_blank" rel="noopener">Bühnenansicht für Bildschirmfreigabe öffnen ↗</a></section>
    <section class="card danger-zone"><h2>Abend zurücksetzen</h2><p>Entfernt alle Gäste, Bewertungen, Tipps und Bingo-Karten. Begriffslisten werden auf die Demo-Listen zurückgesetzt und die Registrierung geschlossen. Alle Admin-Zugänge, der Registrierungscode und die Soundbibliothek bleiben erhalten.</p>${button('Abend zurücksetzen', 'confirm-reset', 'danger full')}</section>
    <section class="card danger-zone"><h2>Vollständig neu anfangen</h2><p>Löscht zusätzlich alle Admin-Zugänge und den Registrierungscode. Danach muss die App neu eingerichtet werden. Alle angemeldeten Zugänge werden ungültig.</p><p>${state.localSetup ? 'An diesem lokalen Rechner kannst du anschließend einen neuen Admin-Zugang anlegen.' : 'Du brauchst den Einrichtungsschlüssel aus der Serverkonfiguration – zur Bestätigung und anschließend für den neuen Admin-Zugang.'}</p>${button('Alles inklusive Admin löschen', 'confirm-factory-reset', 'danger full')}</section>`;
}
function testEveningAdmin() {
  const active = state.event.testEvening;
  const needsReset = state.participants.length > 0 || state.event.revealed || state.event.currentId;
  const url = new URL('.', location.href).href;
  const localOnly = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  return `<section class="card test-admin"><div class="section-heading"><h2>Testabend</h2>${badge(active ? 'Testdaten aktiv' : 'Zum Ausprobieren')}</div>${active ? `<p>Der Testabend läuft unter der normalen Adresse. Deine Freunde legen mit dem Registrierungscode eigene Zugänge an und können sofort bewerten, Wörter raten und Bingo spielen.</p><p>Drei Beispielvorträge sind freigegeben. Vor dem ersten Live-Vortrag wählen mindestens zwei echte Gäste einen Moderator. Weitere Vorträge und die Auflösung steuerst du anschließend wie gewohnt. Für die Rankings sind bereits Beispielbewertungen hinterlegt.</p><label class="share-label">Adresse für deine Freunde<input id="evening-url" type="url" readonly value="${e(url)}"></label>${button('Adresse kopieren','copy-evening-url','secondary full')}${localOnly ? '<p class="muted">Diese localhost-Adresse funktioniert nur auf deinem Rechner. Für Freunde brauchst du die erreichbare VPS-Adresse oder zum Testen im selben WLAN die Netzwerkadresse deines PCs.</p>' : ''}<p><strong>Nach der Probe:</strong> „Abend zurücksetzen“ entfernt Beispielpersonen und alle Testanmeldungen. Admin-Zugang und Registrierungscode bleiben erhalten.</p>` : `<p>Füllt den normalen Abend mit vier Beispielpersonen, kurzen Vorträgen, Worttipps und neun Bewertungen. Drei Beispielvorträge sind bereits bewertbar. Live-Vorträge können erst nach der Wahl eines Moderators durch echte Gäste gestartet werden. Die Registrierung wird geöffnet.</p><p>${needsReset ? 'Es sind bereits Abenddaten vorhanden. Setze den Abend zuerst über „Abend zurücksetzen“ zurück.' : !state.adminSettings.registrationPinConfigured ? 'Lege zuerst oben einen Registrierungscode fest. Deine Freunde verwenden ihn auch beim Testen.' : 'Bereit für die Probe. Deine Freunde nutzen die normale Adresse und den festgelegten Registrierungscode.'}</p>${button('Testabend starten','confirm-test-evening','secondary full',needsReset || !state.adminSettings.registrationPinConfigured ? 'disabled' : '')}`}</section>`;
}
function pools() {
  return `${intro('DAS MATERIAL FÜR DEN ABEND', 'Geheime Zutaten.', 'Ein Begriff pro Zeile. Du kannst eine komplette Liste hineinkopieren oder als Textdatei importieren.')}
    <div class="notice">Die mitgelieferten Listen sind Demo-Inhalte. Änderungen gelten für neue Zuteilungen. Bereits vergebene Wörter und Bingo-Karten bleiben gleich.</div>
    ${[['words','Geheime Wörter',3],['bingo','Bingo-Begriffe',16]].map(([kind,title,min])=>`<section class="card"><form id="pool-${kind}" data-pool="${kind}"><div class="section-heading"><h2>${title}</h2>${badge(`${state.pools[kind].length} Begriffe`, 'green')}</div><p>Mindestens ${min} unterschiedliche Begriffe. Maximal 1.000. Doppelte Begriffe werden beim Speichern zusammengeführt.</p><label class="file-import">Textdatei importieren<input type="file" accept=".txt,text/plain" data-import="${kind}"></label><label>Begriffsliste<textarea name="terms" rows="10" spellcheck="false">${e(poolDrafts[kind] ?? state.pools[kind].join('\n'))}</textarea></label><button class="primary full">${title} speichern</button></form></section>`).join('')}${recordingPhraseAdmin()}`;
}
function users() {
  const accounts = state.adminUsers || [];
  const selected = accounts.find(p=>p.id===selectedUserId);
  if (selected) return userDetails(selected);
  selectedUserId = null;
  const active = accounts.filter(p=>p.recentlyActive);
  const visible = userFilter === 'active' ? active : userFilter === 'pending' ? accounts.filter(p=>p.passwordChangeRequired) : accounts;
  return `${intro('DIE EINGEWEIHTEN', 'Benutzer verwalten.', 'Tippe auf eine Akte für Aktivität, Spielstatistiken und Zugangshilfe.')}
    <div class="admin-stats"><div class="card"><strong>${accounts.length}</strong><span>Benutzer insgesamt</span></div><div class="card"><strong>${active.length}</strong><span>Kürzlich aktiv</span></div></div>
    <div class="user-filters" role="group" aria-label="Benutzer filtern">${[['all','Alle'],['active','Aktiv · 2 Min.'],['pending','Kennwort offen']].map(([key,label])=>`<button class="secondary" data-user-filter="${key}" aria-pressed="${userFilter===key}">${label}</button>`).join('')}</div>
    <p class="muted">„Kürzlich aktiv“ heißt: Die App hat sich in den letzten zwei Minuten gemeldet – auch durch automatische Aktualisierung.</p>
    ${visible.length ? `<div class="guest-list">${visible.map(p=>`<button class="card user-row" data-user="${p.id}" aria-label="Benutzerakte ${e(p.name)} öffnen"><span class="avatar">${e(p.name.slice(0,1).toUpperCase())}</span><span class="user-row-info"><strong>${e(p.name)}</strong><small>${p.admin ? 'Admin' : p.demo ? 'Demo · kein Login' : 'Gast'} · ${p.recentlyActive ? 'Kürzlich aktiv' : 'Nicht kürzlich aktiv'}</small><small>Letzte Anmeldung: ${formatAccountTime(p.lastLoginAt)}</small><small>Erfolgreiche Anmeldungen: <b>${p.loginCount}</b></small>${p.passwordChangeRequired ? badge('Kennwortwechsel erforderlich') : ''}</span>${icon('chevron')}</button>`).join('')}</div>` : empty('Keine passenden Benutzer', 'Mit einem anderen Filter siehst du die übrigen Zugänge.', 'home')}`;
}
function formatAccountTime(timestamp) {
  return timestamp === null ? 'Nicht erfasst' : e(new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short'}).format(new Date(timestamp*1000)));
}
function userDetails(p) {
  const row = (label,value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return `${button('Zur Benutzerübersicht','back-users','text-button back')}${intro('BENUTZERAKTE',p.name,p.admin ? 'Admin-Zugang' : p.demo ? 'Beispielperson ohne nutzbaren Login' : 'Persönlicher Gastzugang')}${adminRoleControl(p)}
    <section class="card"><div class="section-heading"><h2>Zugang & Aktivität</h2>${badge(p.recentlyActive ? 'Kürzlich aktiv' : 'Nicht kürzlich aktiv',p.recentlyActive?'green':'')}</div>
    <dl class="account-facts">${row('Registriert',formatAccountTime(p.registeredAt))}${row('Letzte Anmeldung',formatAccountTime(p.lastLoginAt))}${row('Zuletzt gesehen',formatAccountTime(p.lastSeenAt))}${row('Letzte Aktion',formatAccountTime(p.lastActionAt))}${row('Erfolgreiche Anmeldungen',p.loginCount)}${row('Kennwortstatus',p.passwordChangeRequired ? 'Eigenes Kennwort noch erforderlich' : p.demo ? 'Login deaktiviert' : 'Kein Wechsel erforderlich')}${p.passwordResetAt ? row('Kennwort zurückgesetzt',formatAccountTime(p.passwordResetAt)) : ''}${p.passwordChangedAt ? row('Eigenes Kennwort gesetzt',formatAccountTime(p.passwordChangedAt)) : ''}</dl>
    <p class="muted">Zeiten in deiner lokalen Zeitzone. Frühere Daten bestehender Konten sind nicht nachträglich rekonstruierbar. Die erste Anmeldung bei der Registrierung zählt mit. Fehlgeschlagene Versuche und Seitenaktualisierungen zählen nicht.</p></section>
    ${electionEligibility(p)}${!p.admin ? `<section class="card"><h2>Der Abend in Zahlen</h2><dl class="account-facts">${row('Vortrag',p.id===state.event.currentId ? 'Präsentiert gerade' : p.presented ? 'Bereits freigegeben' : 'Noch nicht freigegeben')}${row('Bewertungen abgegeben',`${p.ratingsGiven} von ${p.ratingsAvailable} möglichen`)}${row('Bewertungen erhalten',p.ratingsReceived)}${row('Worttipp-Felder ausgefüllt',p.guessFieldsFilled)}${row('Bingo-Felder markiert',`${p.bingoMarked} von 16`)}${row('Vollständige Bingo-Linien',p.bingoLines)}</dl><p class="muted">Geheime Wörter, konkrete Bewertungen und richtige Tipps bleiben bis zur gemeinsamen Auflösung verborgen.</p></section>` : ''}
    ${!p.admin?questionStatsCard(p.questions)+questionHistoryCard(p.name):''}
    ${!p.admin && !p.demo ? `<section class="card"><h2>Kennwort vergessen?</h2><p>Vergib ein vorläufiges Kennwort und teile es deinem Freund persönlich mit. Alle bisherigen Sitzungen werden ungültig. Nach der Anmeldung muss er zuerst ein eigenes Kennwort setzen.</p><button class="secondary full" data-reset-password="${p.id}">Kennwort zurücksetzen</button></section>` : ''}
    ${!p.admin ? `<section class="card danger-zone"><h2>Benutzer entfernen</h2><p>Löscht diese Person einschließlich ihrer Bewertungen, Worttipps und Bingo-Daten.</p><button class="danger full" data-delete="${p.id}">Benutzer löschen</button></section>` : ''}`;
}
function passwordChange() {
  return `<div class="app-shell">${header()}<main class="shell">${intro('DEIN ZUGANG', 'Ein Kennwort nur für dich.', 'Du bist mit einem vorläufigen Kennwort angemeldet. Lege zuerst dein eigenes Kennwort fest, um wieder mitzuspielen.')}
    <section class="card"><form id="change-password-form"><label>Vorläufiges Kennwort<input name="currentPassword" type="password" autocomplete="current-password" required maxlength="256"></label><label>Neues eigenes Kennwort<input name="newPassword" type="password" autocomplete="new-password" required maxlength="256" aria-describedby="change-password-hint" placeholder="8–128 Zeichen"></label>${passwordHint('change-password-hint')}<label>Neues Kennwort wiederholen<input name="repeatPassword" type="password" autocomplete="new-password" required maxlength="256"></label><p>Wähle ein anderes Kennwort als das vorläufige. Anschließend meldest du dich mit deinem neuen Kennwort an.</p><button class="primary full">Eigenes Kennwort speichern</button></form></section></main></div>`;
}
const scoreText = n => n.toLocaleString('de-DE', {maximumFractionDigits:2, minimumFractionDigits:1});
function results() {
  if (!state.event.revealed) return empty('Noch unter Verschluss', 'Der Admin gibt die Ergebnisse am Ende gemeinsam frei.', 'words');
  const ceremony = ceremonyPanel();
  if (!state.ceremony?.complete) return ceremony;
  return `${ceremony}${certificateCard()}${questionStatsCard(state.results?.find(r=>r.id===state.me.id)?.questions)}${intro('AKTE GESCHLOSSEN', 'Die Wahrheit ist raus.', 'Alle Ergebnisse und geheimen Wörter sind jetzt freigegeben.')}
    <section class="card"><div class="section-heading"><h2>Beste Präsentation</h2>${icon('cup')}</div><p>Durchschnitt aller Bewertungen, auf zwei Nachkommastellen gewertet. Die Kategorien zählen gleich viel.</p>${completeRanking('presentation')}</section>
    <section class="card"><h2>Die besten Spürnasen</h2><p>Ein Punkt pro richtig erkanntem Wort. Doppelte Tipps zählen nur einmal.</p>${completeRanking('words')}</section>
    <div class="section-heading"><h2>Alle geheimen Wörter</h2></div>${state.results.map(r=>`<section class="card reveal-card"><div class="section-heading"><h3>${e(r.name)}</h3>${r.bingoLines ? badge(`${r.bingoLines} Bingo-Linien`,'green') : ''}</div><div class="revealed-words">${r.words.map(w=>`<span>${e(w)}</span>`).join('')}</div>${r.averages ? `<div class="category-results">${categories.map(([title],i)=>`<div><span>${title}</span><strong>${scoreText(r.averages[i])}</strong></div>`).join('')}</div>` : '<p class="muted">Keine Bewertung erhalten.</p>'}${state.ratings.find(v=>v.targetId===r.id) ? `<p class="muted">Deine Tipps: ${state.ratings.find(v=>v.targetId===r.id).guesses.map(g=>e(g || '–')).join(' · ')}</p>` : ''}</section>`).join('')}`;
}
const awardLabels = {presentation:'Beste Präsentation',words:'Die besten Spürnasen'};
function completeRanking(kind) {
  const rows=state.ceremony.rankings[kind].all;
  return rows.length ? rows.map(r=>`<div class="ranking-row"><span class="rank ${r.rank===1?'first':''}">${r.rank}</span><div><strong>${e(r.name)}</strong></div><strong class="rank-score">${scoreText(r.score)}<small> ${kind==='presentation'?'/ 10':'Punkte'}</small></strong></div>`).join('') : '<p class="muted">Keine Bewertungen vorhanden.</p>';
}
function podium(kind) {
  const ranking=state.ceremony.rankings[kind];
  return `<div class="podium" aria-label="${awardLabels[kind]}">${[2,1,3].map(rank=>{
    const place=ranking.podium.find(p=>p.rank===rank);
    const key=`${state.event.generation}-${kind}-${rank}`;
    const animate=place.revealed&&!animatedAwards.has(key);
    if(place.revealed)animatedAwards.add(key);
    return `<section class="podium-place place-${rank} ${place.revealed?'unsealed':'sealed'} ${animate?'award-arrives':''}"><div class="podium-winners"><span class="podium-seal" aria-hidden="true">${place.revealed?['','★','✦','✧'][rank]:'?'}</span>${place.revealed ? place.winners.length ? place.winners.map(w=>`<p class="winner-name">${e(w.name)}</p>`).join('')+`<p class="winner-score">${scoreText(place.winners[0].score)} <small>${kind==='presentation'?'/ 10':'Punkte'}</small></p>${place.winners.length>1?'<p class="shared-place">Gemeinsam auf diesem Platz</p>':''}` : '<p class="empty-place">Dieser Platz ist nicht vergeben.</p>' : '<p class="sealed-label">Noch unter<br>Verschluss</p>'}</div><div class="podium-step"><span>${rank}</span><small>PLATZ</small></div></section>`;
  }).join('')}</div>`;
}
function ceremonyControls() {
  if(!state.me.admin)return '';
  const c=state.ceremony;
  return `<section class="card ceremony-controls"><h2>Du führst durch die Siegerehrung</h2><p>Jedes Ranking wird getrennt von Platz 3 bis Platz 1 enthüllt. Alle Personen mit gleicher Punktzahl stehen gemeinsam auf ihrer Stufe.</p><div class="award-control-grid">${Object.entries(awardLabels).map(([kind,label])=>`<div><h3>${label}</h3><p>${c.rankings[kind].step} von 3 Stufen sichtbar</p>${!c.complete&&c.rankings[kind].step<3 ? `<button class="primary full" data-award-kind="${kind}" data-award-rank="${3-c.rankings[kind].step}">Platz ${3-c.rankings[kind].step} enthüllen</button>` : '<p class="muted">Podest vollständig enthüllt</p>'}${!c.complete ? `<button class="text-button full" data-stage-focus="${kind}">Auf der Bühne anzeigen</button>` : ''}</div>`).join('')}</div>${!c.complete ? button('Alle Ergebnisse & Wörter freigeben','ceremony-finish','secondary full',c.rankings.presentation.step<3||c.rankings.words.step<3?'disabled':'') : '<p>Die vollständigen Ergebnisse sind freigegeben.</p>'}<a class="stage-link" href="./#buehne" target="_blank" rel="noopener">Bühnenansicht für Bildschirmfreigabe öffnen ↗</a></section>`;
}
function ceremonyPanel() {
  const c=state.ceremony;
  const kind=ceremonyKind||c.focus;
  return `${intro('MUT ZUM ALUHUT · SIEGEREHRUNG','Ruhm unter Vorbehalt.',c.complete?'Das sind eure ausgezeichneten Theorien und Spürnasen.':'Die Akten sind geschlossen. Wer landet auf dem Podest?')}
    <div class="award-tabs" role="group" aria-label="Ranking auswählen">${Object.entries(awardLabels).map(([key,label])=>`<button class="secondary" data-award-view="${key}" aria-pressed="${kind===key}">${label}</button>`).join('')}</div><h2 class="award-heading">${awardLabels[kind]}</h2>${podium(kind)}<p class="ceremony-status" role="status">${c.complete?'Alle Ergebnisse sind freigegeben.':c.rankings[kind].step===0?'Noch kein Platz freigegeben. Die Enthüllung beginnt gleich.':c.rankings[kind].step===3?'Dieses Podest ist vollständig. Weiter geht’s mit dem Admin.':`Platz ${4-c.rankings[kind].step} ist enthüllt. Die nächste Stufe bleibt noch geheim.`}</p>${ceremonyControls()}`;
}
function stageView() {
  if (['election','moderator'].includes(state.stagePhase)) return electionStageView();
  if (state.livePresentation) return `<div class="stage-shell stage-slides"><header class="stage-header">${brand()}<span>LIVE · ${e(state.livePresentation.name)}</span>${stageCountdown(state.livePresentation)}${questionClock(state.livePresentation)}</header><main class="stage-main">${slideMarkup(state.livePresentation)}</main><footer class="stage-footer"><a href="./">Zur App</a><span id="stage-connection">Verbunden · aktualisiert sich automatisch</span>${button('Vollbild','fullscreen','text-button')}</footer></div>`;

  const c=state.ceremony;
  const kind=c?.focus||'presentation';
  return `<div class="stage-shell"><header class="stage-header">${brand()}<span class="stage-kicker">${c?'DIE DIGITALE SIEGEREHRUNG':state.stagePhase==='pause'?'VORTRAGSPAUSE':'DER THEORIEABEND'}</span></header><main class="stage-main">${c ? `<p class="eyebrow">${c.complete?'DIE AUSGEZEICHNETEN':'DIE AKTE WIRD ENTHÜLLT'}</p><h1>${awardLabels[kind]}</h1>${podium(kind)}<p class="ceremony-status" role="status">${c.rankings[kind].step===0?'Noch streng geheim. Gleich beginnt die Enthüllung.':c.complete?'Applaus für alle Aluhüte!':'Die nächsten Plätze enthüllt der Admin.'}</p>${c.complete?`<div class="award-tabs">${Object.entries(awardLabels).map(([key,label])=>`<button class="secondary" data-award-stage="${key}">${label}</button>`).join('')}</div>`:''}` : `<div class="stage-wait">${icon('hat')}<p class="eyebrow">MUT ZUM ALUHUT</p><h1>${state.stagePhase==='pause'?'Zeit für die nächste Theorie.':'Die Spannung steigt.'}</h1><p>${state.stagePhase==='pause'?'Kurze Pause. Sobald der Admin den nächsten Vortrag startet, geht es hier automatisch weiter.':'Hier begleitet ihr den ganzen Abend: Moderatorwahl, Vorträge und Siegerehrung. Die Bühne wechselt automatisch.'}</p></div>`}</main><footer class="stage-footer"><a href="./">Zur App</a><span id="stage-connection" role="status">Verbunden · aktualisiert sich automatisch</span><button class="text-button" data-action="fullscreen">Vollbild</button></footer></div>`;
}
function electionChart() {
  const election=state.election;
  if(!election||election.status==='idle')return '';
  const max=Math.max(1,election.total);
  return `<div class="election-chart" aria-label="Live-Stimmen je Kandidat">${election.candidates.map(p=>`<div class="election-bar"><div><strong>${e(p.name)}</strong><span>${p.votes} ${p.votes===1?'Stimme':'Stimmen'}</span></div><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="election-track" width="100" height="8"/><rect class="election-fill" width="${p.votes/max*100}" height="8"/></svg></div>`).join('')}</div>`;
}
function electionBallot() {
  const el=state.election;
  return `${intro(el.round===1?'DER ABEND BEGINNT':`STICHWAHL · RUNDE ${el.round}`,'Wer moderiert heute?','Die gewählte Person wird Propaganda- & Erleuchtungsminister auf eurer Urkunde. Du kannst dich nicht selbst wählen.')}${el.previousRound?`<aside class="note"><p>Gleichstand: ${el.previousRound.leaders.map(e).join(', ')} mit je ${el.previousRound.votes} Stimmen. Nur diese Personen stehen noch zur Wahl.</p></aside>`:''}<div class="election-progress"><strong>${el.voted} von ${el.total}</strong><span>haben abgestimmt · noch ${el.remaining} offen</span></div>${el.canVote?`<div class="election-candidates">${el.candidates.map(p=>`<button class="election-candidate" data-election-vote="${p.id}" ${p.id===state.me.id?'disabled':''}><span>${e(p.name)}</span><small>${p.id===state.me.id?'Du selbst':'Wählen'}</small></button>`).join('')}</div>`:`<section class="card election-wait"><h2>${el.hasVoted?'Danke, deine Stimme zählt.':'Wir warten auf die Entscheidung.'}</h2><p>${el.hasVoted?'Sobald die Runde abgeschlossen ist, geht es automatisch weiter.':el.eligibleVoter?'Die Runde wird ausgewertet.':'Du hast in dieser Runde keine gültige Wahlmöglichkeit oder bist erst nach Wahlbeginn hinzugekommen.'}</p></section>`}${electionChart()}`;
}
function electionStageView() {
  const el=state.election;
  return `<div class="stage-shell election-stage"><header class="stage-header">${brand()}<span>LIVE · MODERATORWAHL</span></header><main class="stage-main">${!el||el.status==='idle'?'<div class="stage-wait"><p class="eyebrow">GLEICH GEHT ES LOS</p><h1>Wer führt durch den Abend?</h1><p>Die Moderatorwahl wird vom Admin gestartet.</p></div>':el.status==='complete'?`<div class="election-winner"><p class="eyebrow">GEWÄHLT · MODERATOR</p><h1>${e(el.winner.name)}</h1><p>Die Moderation des Abends steht fest. Sobald der Admin einen Vortrag startet, erscheinen hier automatisch die Folien.</p></div>${electionChart()}`:`<div class="election-stage-heading"><div><p class="eyebrow">${el.round===1?'DIE MODERATORWAHL':`STICHWAHL · RUNDE ${el.round}`}</p><h1>Jede Stimme zählt.</h1></div><div class="election-progress"><strong>${el.voted} / ${el.total}</strong><span>Noch ${el.remaining} Stimmen offen</span></div></div>${el.previousRound?`<p class="election-round-note">Gleichstand in Runde ${el.previousRound.round}: ${el.previousRound.leaders.map(e).join(', ')} · je ${el.previousRound.votes} Stimmen</p>`:''}${electionChart()}`}</main><footer class="stage-footer"><a href="./">Zur App</a><span id="stage-connection" role="status">Verbunden · aktualisiert sich automatisch</span>${button('Vollbild','fullscreen','text-button')}</footer></div>`;
}
function electionEligibility(p) {
  if(p.admin||p.demo)return '';
  const fixed=state.election?.status!=='idle';
  return `<section class="card"><h2>Moderatorwahl</h2><label class="election-checkbox"><input type="checkbox" data-moderator-eligible="${p.id}" ${p.moderatorEligible?'checked':''} ${fixed?'disabled':''}><span>Als Moderator wählbar</span></label><p>Auch ausgeschlossene Kandidaten dürfen abstimmen. ${fixed?'Seit Wahlbeginn ist die Kandidatenliste fest.':'Alle normalen Gäste sind zunächst wählbar.'}</p></section>`;
}
function electionAdmin() {
  const el=state.election,active=el?.status==='voting',complete=el?.status==='complete';
  return `<section class="card election-admin"><h2>Abend starten · Moderatorwahl</h2><form id="certificate-settings-form"><label>Minister für Matrix-Störung & Elektrosmog · Name auf der Urkunde<input name="president2Name" maxlength="80" minlength="2" value="${e(state.adminSettings.certificatePresident2Name)}" placeholder="Vorname Nachname" required></label><button class="secondary full">Namen speichern</button></form><p>Propaganda- & Erleuchtungsminister wird gewählt. Minister für Matrix-Störung & Elektrosmog legst du hier frei fest. Die Urkunden stehen nach vollständiger Ergebnisfreigabe zum Download bereit.</p>${complete?`<div class="election-winner"><p>Gewählter Moderator · Propaganda- & Erleuchtungsminister</p><h3>${e(el.winner.name)}</h3></div>`:active?`<div class="election-progress"><strong>Runde ${el.round} · ${el.voted} / ${el.total}</strong><span>Noch ${el.remaining} Stimmen offen</span></div>${electionChart()}${button('Runde vorzeitig schließen','election-close','secondary full',el.voted===0?'disabled':'')}<p class="muted">Es zählen die abgegebenen Stimmen. Ein Gleichstand führt ausschließlich zu weiteren Stichwahlen.</p>`:`<p>Alle echten Gäste werden beim Start als Wähler festgehalten. Wählbar sind alle außer den in der Benutzerverwaltung ausgeschlossenen Personen. Technische Admin- und Demo-Zugänge nehmen nicht teil.</p>${button('Abend starten & Moderator wählen','election-start','primary full',state.event.revealed||state.event.currentId||!state.adminSettings.certificatePresident2Name?'disabled':'')}<p class="muted">Beende einen laufenden Vortrag, bevor du die Wahl startest. Während der Wahl bleiben Vorträge und Ergebnisfreigabe gesperrt.</p>`}<a class="stage-link" href="./#buehne" target="_blank" rel="noopener">Gemeinsame Bühne für den ganzen Abend öffnen ↗</a></section>`;
}
function certificateCard() {
  if(state.me.admin)return '';
  if(!state.certificateAvailable)return `<section class="card"><h2>Deine Urkunde</h2><p>Für den Download müssen die Moderatorwahl abgeschlossen und der Name für Minister für Matrix-Störung & Elektrosmog im Admin-Menü hinterlegt sein.</p></section>`;
  return `<section class="card certificate-card"><p class="eyebrow">DEINE AUSZEICHNUNG</p><h2>Das bleibt in Erinnerung.</h2><p>Deine Urkunde mit beiden Platzierungen, aktuellem Datum und den zwei Ministern des Abends.</p><a class="primary full" href="/certificate" download="mut-zum-aluhut-ehrenurkunde.pdf">Urkunde als PDF herunterladen</a></section>`;
}
function render() {
  if(tab==='bingo'&&!state.event.bingoOpen)tab='home';
  syncQuestionAudio(state);
  syncOwnRecording(state);
  syncLandscape(state);
  if(syncVoiceScreen(state))return;
  if(state.me?.pizzaRequired){root.innerHTML=`<div class="app-shell pizza-shell">${header()}<main class="shell">${pizzaForm(true)}</main></div>`;return;}
  const owner = state.me?.id || null;
  const p = state.me?.presentation;
  const unavailable = !p?.isPresenter || !state.event.uploadsOpen || p.uploadLocked || state.event.revealed || ['queued','processing'].includes(p.upload?.status);
  if (owner !== presentationFileOwner || unavailable) presentationFileInput.value = '';
  presentationFileOwner = owner;
  presentationFileInput.disabled = unavailable;
  if (!state.me) { root.innerHTML = auth(); addPasswordToggles(root); return; }
  if (state.me.passwordChangeRequired) { root.innerHTML = passwordChange(); addPasswordToggles(root); return; }
  if (stageMode) { root.innerHTML = stageView(); updateCountdown(); return; }
  if (!state.me.admin && state.election?.status==='voting') {
    root.innerHTML=`<div class="app-shell election-shell">${header()}<main class="shell">${electionBallot()}</main></div>`;
    return;
  }
  if (state.me.admin && !['admin','pools','users','results'].includes(tab)) tab = 'admin';
  if (!state.me.admin && ['admin','pools','users'].includes(tab)) tab = 'home';
  const views = {home,profile,words,talks,bingo,admin,pools,users,results};
  root.innerHTML = `<div class="app-shell ${state.me.admin ? 'admin-shell' : ''}">${header()}<main id="main" class="shell">${!state.me.admin && !(ownRemoteActive() || tab==='talks' && selectedId===state.me.id) ? `<div data-live-panel>${livePanel()}</div>` : ''}${tab==='profile'&&!state.me.admin?pizzaProfile():''}${(views[tab] || home)()}</main><footer class="page-footer">Aluhut sitzt? Dann kann nichts schiefgehen.<a class="docs-link" href="/docs">Hier geht’s zur Doku für Nerds</a></footer>${navigation()}</div>`;
  document.querySelector('.app-shell')?.classList.toggle('remote-shell',ownRemoteActive());
  updateOwnRecordingControls();
  updateBingoSwitchButton();
  updateCountdown();
  setTimeout(maybeAskViewing, 25);
}
function navigate(next, target = null) {
  const go = () => { dirty = false; poolDrafts = {}; remoteOverview=false; tab = next; selectedId = target; render(); window.scrollTo({top:0}); };
  if (dirty) {
    showDialog('<h2>Ungespeicherte Änderungen</h2><p>Deine letzten Eingaben wurden noch nicht gespeichert. Möchtest du die Ansicht trotzdem verlassen?</p><div class="dialog-actions"><button class="secondary" data-close>Hier bleiben</button><button class="danger" id="discard">Verwerfen</button></div>');
    modal.querySelector('#discard').onclick = () => { modal.close(); go(); };
  } else go();
}
function showDialog(html) {
  modal.innerHTML = html;
  addPasswordToggles(modal);
  const feedback = document.createElement('p');
  feedback.className = 'dialog-error';
  feedback.dataset.dialogError = '';
  feedback.setAttribute('role', 'alert');
  feedback.tabIndex = -1;
  feedback.hidden = true;
  const actions = modal.querySelector('.dialog-actions');
  if (actions) actions.before(feedback);
  else modal.append(feedback);
  modal.showModal();
}
root.addEventListener('click', async event => {
  const el = event.target.closest('button');
  if (!el || busy) return;
  if(el.dataset.electionVote){
    const election=state.election,candidate=election.candidates.find(p=>p.id===el.dataset.electionVote);
    if(!candidate)return;
    showDialog(`<h2>${e(candidate.name)} wählen?</h2><p>Du hast eine Stimme in dieser Runde. Nach dem Absenden ist sie fest.</p><div class="dialog-actions"><button type="button" class="secondary" data-close>Zurück</button><button type="button" class="primary" id="confirm-election-vote">Stimme abgeben</button></div>`);
    modal.querySelector('#confirm-election-vote').onclick=()=>mutate('election-vote',{electionId:election.id,round:election.round,candidateId:candidate.id},'Deine Stimme wurde gezählt.');return;
  }
  if(el.dataset.awardView){ceremonyKind=el.dataset.awardView;render();return;}
  if(el.dataset.awardStage){state.ceremony.focus=el.dataset.awardStage;render();return;}
  if(el.dataset.awardKind){await mutate('ceremony-step',{kind:el.dataset.awardKind,rank:Number(el.dataset.awardRank),generation:state.event.generation},'Podestplatz enthüllt.',()=>{ceremonyKind=null;});return;}
  if(el.dataset.stageFocus){await mutate('ceremony-focus',{kind:el.dataset.stageFocus,generation:state.event.generation},'Ranking auf der Bühne ausgewählt.',()=>{ceremonyKind=null;});return;}
  if (el.dataset.user) { selectedUserId=el.dataset.user; render(); window.scrollTo({top:0}); return; }
  if (el.dataset.userFilter) { userFilter=el.dataset.userFilter; selectedUserId=null; render(); return; }
  if (el.dataset.resetPassword) {
    const p=state.adminUsers.find(p=>p.id===el.dataset.resetPassword);
    showDialog(`<h2>Kennwort für ${e(p.name)} zurücksetzen</h2><p>Alle bisherigen Anmeldungen werden ungültig. Das vorläufige Kennwort wird nur gehasht gespeichert und kann später nicht ausgelesen werden.</p><form id="reset-user-password-form" data-id="${p.id}"><label>Vorläufiges Kennwort<input name="temporaryPassword" type="password" autocomplete="new-password" required maxlength="256" aria-describedby="temporary-password-hint" placeholder="8–128 Zeichen"></label>${passwordHint('temporary-password-hint')}<label>Vorläufiges Kennwort wiederholen<input name="repeatPassword" type="password" autocomplete="new-password" required maxlength="256"></label><label>Dein Admin-Kennwort<input name="adminPassword" type="password" autocomplete="current-password" required maxlength="256"></label><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="primary">Vorläufiges Kennwort setzen</button></div></form>`);
    return;
  }
  if (el.dataset.tab) { navigate(el.dataset.tab); return; }
  if (el.dataset.talk) { navigate('talks', el.dataset.talk); return; }
  if (el.dataset.bingo !== undefined) {
    const index = Number(el.dataset.bingo);
    const before = winningLines(state.me.marked).length;
    await mutate('bingo', {index,marked:!state.me.marked.includes(index)}, null, () => { if (winningLines(state.me.marked).length > before) toast('Bingo! Eine vollständige Linie.'); });
    return;
  }
  if (el.dataset.delete) {
    const p = state.participants.find(p=>p.id===el.dataset.delete);
    showDialog(`<h2>${e(p.name)} löschen?</h2><p>Der Zugang, die Wörter, Bingo-Karte sowie alle abgegebenen und erhaltenen Bewertungen und Tipps werden endgültig gelöscht.</p><form id="delete-form" data-id="${p.id}"><label>Zur Bestätigung „${e(p.name)}“ eingeben<input name="confirmName" autocomplete="off" required></label><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="danger">Benutzer löschen</button></div></form>`);
    return;
  }
  switch(el.dataset.action) {
    case 'choose-presentation':
      // Synchronous call inside the actual tap: retain Safari's user activation.
      presentationFileInput.click();
      break;
    case 'ceremony-finish': await mutate('ceremony-finish',{generation:state.event.generation},'Alle Ergebnisse und Wörter sind jetzt freigegeben.'); break;
    case 'fullscreen': try { if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast('Nutze bei Bedarf den Vollbildmodus deines Browsers.',true); } break;
    case 'back-users': selectedUserId=null; render(); window.scrollTo({top:0}); break;
    case 'confirm-test-evening':
      showDialog('<h2>Testabend starten?</h2><p>Legt vier klar gekennzeichnete Beispielpersonen mit Vorträgen und Bewertungen an. Die Registrierung wird mit deinem vorhandenen Code geöffnet. Vor dem ersten Live-Vortrag müssen mindestens zwei echte Gäste angemeldet sein und einen Moderator wählen.</p><p>Ihr spielt unter der normalen Adresse. Danach kannst du alle Testdaten mit „Abend zurücksetzen“ entfernen.</p><form id="test-evening-form"><input type="hidden" name="confirmation" value="TESTABEND"><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="primary">Testabend starten</button></div></form>');
      break;
    case 'copy-evening-url': {
      const field=document.querySelector('#evening-url');
      try { await navigator.clipboard.writeText(field.value); toast('Adresse kopiert. Teile den Registrierungscode separat mit deinen Freunden.'); }
      catch { field.focus(); field.select(); toast('Adresse markiert. Du kannst sie jetzt kopieren.'); }
      break;
    }
    case 'other-name': authStep='name'; render(); break;
    case 'toggle-words': showWords=!showWords; render(); break;
    case 'profile': navigate('profile'); break;
    case 'toggle-bingo': await toggleBingo(); break;
    case 'toggle-questions': await mutate('question-settings',{open:!state.event.questionsOpen},'Freigabe für Zwischenfragen aktualisiert.'); break;
    case 'landscape-open': openLandscape(); break;
    case 'follow-phone': viewingChoices.set(state.livePresentation.runId,'phone'); updateLivePanel(); break;
    case 'follow-tv': viewingChoices.set(state.livePresentation.runId,'tv'); updateLivePanel(); break;
    case 'slide-prev': case 'slide-next': {
      const live=state.livePresentation;
      await mutate('slide',{runId:live.runId,revision:live.revision,slide:live.slide+(el.dataset.action==='slide-next'?1:-1)});
      if(!busy)refresh();
      break;
    }
    case 'timer-start': case 'timer-pause': case 'timer-reset': {
      const live=state.livePresentation;if(!live)return;
      await mutate('timer',{runId:live.runId,revision:live.timer.revision,command:el.dataset.action.slice(6)});
      refresh();break;
    }
    case 'toggle-profile-editing': case 'toggle-uploads': {
      const profile=el.dataset.action==='toggle-profile-editing';
      await mutate('presentation-access',{kind:profile?'profile':'uploads',open:!(profile?state.event.profileEditingOpen:state.event.uploadsOpen)},'Freigabe aktualisiert.');break;
    }
    case 'election-start':
      showDialog('<h2>Den Abend mit der Wahl starten?</h2><p>Die Teilnehmer- und Kandidatenliste wird jetzt festgehalten. Alle Gäste sehen bis zur Entscheidung ausschließlich die Wahl. Später angemeldete neue Gäste warten auf das Ergebnis.</p><div class="dialog-actions"><button class="secondary" data-close>Abbrechen</button><button class="primary" id="start-election-confirm">Wahl starten</button></div>');
      modal.querySelector('#start-election-confirm').onclick=()=>mutate('election-start',{confirmation:'WAHL STARTEN'},'Die Moderatorwahl läuft.');break;
    case 'election-close': {
      const election=state.election;
      showDialog(`<h2>Wahlrunde vorzeitig schließen?</h2><p>Noch ${election.remaining} Stimmen fehlen. Die abgegebenen Stimmen entscheiden; bei Gleichstand beginnt eine Stichwahl.</p><div class="dialog-actions"><button class="secondary" data-close>Weiter warten</button><button class="primary" id="close-election-confirm">Runde schließen</button></div>`);
      modal.querySelector('#close-election-confirm').onclick=()=>mutate('election-close',{electionId:election.id,round:election.round,confirmation:'RUNDE SCHLIESSEN'},'Die Runde wurde ausgewertet.');break;
    }
    case 'words': navigate('words'); showWords=true; render(); break;
    case 'results': navigate('results'); break;
    case 'rate-current': navigate('talks', state.event.currentId); break;
    case 'back-talks': navigate('talks'); remoteOverview=true;render(); break;
    case 'logout':
      showDialog(`<h2>Abmelden?</h2><p>${dirty ? 'Ungespeicherte Eingaben gehen verloren. ' : ''}Deine gespeicherten Wörter und Spielstände bleiben erhalten.</p><div class="dialog-actions"><button class="secondary" data-close>Bleiben</button><button class="primary" id="logout-confirm">Abmelden</button></div>`);
      modal.querySelector('#logout-confirm').onclick = () => mutate('logout', {}, 'Abgemeldet.', () => { authStep='name'; authName=''; showWords=false; });
      break;
    case 'toggle-registration': await mutate('registration', {open:!state.event.registrationOpen}, 'Registrierung aktualisiert.'); break;
    case 'pause': await mutate('present', {targetId:null}, 'Vortrag beendet. Bewertungen bleiben offen.'); break;
    case 'confirm-reveal':
      showDialog('<h2>Die Siegerehrung starten?</h2><p>Alle Bewertungen, Worttipps und Bingo-Karten werden geschlossen. Namen auf den Podesten, Punkte und fremde Geheimwörter bleiben zunächst verborgen. Du enthüllst danach beide Rankings getrennt – Platz 3, 2 und 1. Gleichstände teilen sich dieselbe Stufe.</p><form id="reveal-form"><label>Zur Bestätigung AUFLÖSEN eingeben<input name="confirmation" required autocomplete="off"></label><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="primary">Siegerehrung starten</button></div></form>');
      break;
    case 'confirm-reset':
      showDialog('<h2>Abend zurücksetzen?</h2><p>Alle Gäste, Spielstände, Bewertungen, Tipps und eigenen Begriffslisten werden gelöscht. Die Demo-Listen werden wiederhergestellt. Alle Admin-Zugänge, der Registrierungscode und die Soundbibliothek bleiben erhalten.</p><form id="reset-form"><label>Zur Bestätigung ZURÜCKSETZEN eingeben<input name="confirmation" autocomplete="off" required></label><label>Dein Admin-Kennwort<input name="password" type="password" autocomplete="current-password" required></label><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="danger">Abend zurücksetzen</button></div></form>');
      break;
    case 'confirm-factory-reset':
      showDialog(`<h2>Auch den Admin-Zugang löschen?</h2><p>Alle Benutzer einschließlich der Admins, Spielstände, Bewertungen, Tipps, Sounds und der Registrierungscode werden endgültig gelöscht. Die Demo-Begriffslisten werden wiederhergestellt. Du wirst abgemeldet.</p><p>${state.localSetup ? 'Danach kannst du hier am lokalen Rechner die App neu einrichten.' : 'Die Neueinrichtung bleibt durch den Einrichtungsschlüssel aus deiner Serverkonfiguration geschützt.'}</p><form id="factory-reset-form"><label>Zur Bestätigung ALLES LÖSCHEN eingeben<input name="confirmation" autocomplete="off" required></label><label>Dein Admin-Kennwort<input name="password" type="password" autocomplete="current-password" required></label>${state.localSetup ? '' : '<label>Einrichtungsschlüssel<input name="setupToken" type="password" autocomplete="off" required></label>'}<div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="danger">Endgültig zurücksetzen</button></div></form>`);
      break;
  }
});
root.addEventListener('input', event => {
  if (event.target.closest('#rating-form, [data-pool], #registration-pin-form, #change-password-form, #profile-form, #certificate-settings-form, #question-rules-form')) {
    dirty=true;
    const poolForm = event.target.closest('[data-pool]');
    if (poolForm && event.target.name === 'terms') poolDrafts[poolForm.dataset.pool] = event.target.value;
    const status=document.querySelector('#save-status');
    if (status) status.textContent='Noch nicht gespeichert';
  }
});
root.addEventListener('change', async event => {
  if(event.target.matches('[data-admin-role]')) {
    const p=state.adminUsers.find(p=>p.id===event.target.dataset.adminRole),grant=event.target.checked;
    event.target.checked=p.admin;
    if(busy)return;
    showDialog(`<h2>Admin-Rechte ${grant?'vergeben':'entziehen'}?</h2><p>${e(p.name)} ${grant?'erhält alle Admin-Rechte, einschließlich Rechtevergabe und vollständigem Systemreset. Dieser Zugang nimmt dann nicht als Gast am Spiel teil.':'wird wieder zum Gastzugang.'} Alle bisherigen Sitzungen dieser Person werden beendet.</p><form id="admin-role-form" data-id="${p.id}" data-admin="${grant}" data-expected="${p.admin}"><label>Dein Admin-Kennwort<input name="adminPassword" type="password" autocomplete="current-password" required maxlength="256"></label><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button class="primary">Rechte speichern</button></div></form>`);return;
  }
  if(event.target.matches('[data-moderator-eligible]')){
    await mutate('election-eligibility',{targetId:event.target.dataset.moderatorEligible,eligible:event.target.checked},'Wählbarkeit gespeichert.');return;
  }
  if (event.target.matches('[data-timer-duration]')) {
    const live=state.livePresentation;if(!live)return;
    await mutate('timer',{runId:live.runId,revision:live.timer.revision,command:'set',durationSeconds:Number(event.target.value)});
    refresh();return;
  }
  if (event.target.matches('#profile-form select[name=isPresenter]')) {
    document.querySelector('#presentation-details').hidden = event.target.value !== 'yes';
    dirty=true;
    return;
  }
  const kind=event.target.dataset.import;
  if (!kind || !event.target.files[0]) return;
  const file=event.target.files[0];
  if (file.size > 90000) { toast('Die Textdatei darf höchstens 90 KB groß sein.', true); return; }
  poolDrafts[kind]=(await file.text()).replace(/^\uFEFF/,'');
  document.querySelector(`#pool-${kind} textarea`).value=poolDrafts[kind];
  dirty=true;
  toast('Liste importiert. Bitte noch speichern.');
});
root.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const form=event.target, values=Object.fromEntries(new FormData(form));
  if(form.id==='question-rules-form'){
    await mutate('question-rules',{limit:Number(values.limit),requestCooldownSeconds:Number(values.requestCooldownSeconds),rejectionCooldownSeconds:Number(values.rejectionCooldownSeconds)},'Fragenregeln gespeichert. Sie gelten ab sofort.');return;
  }
  if(form.id==='pizza-order-form'){
    await mutate('pizza-order',{size:values.size,wish:values.wish,generation:state.event.generation,revision:Number(form.dataset.revision)},'Deine Pizza ist auf der Liste.',()=>{tab='home';});return;
  }
  if(form.id==='certificate-settings-form'){
    await mutate('certificate-settings',values,'Der Name für das zweite Amt wurde gespeichert.');return;
  }
  if (form.id==='profile-form') {
    await mutate('profile',{isPresenter:values.isPresenter===undefined?state.me.presentation.isPresenter:values.isPresenter==='yes',title:form.elements.title.value,description:form.elements.description.value},'Dein Profil wurde gespeichert.');
    if(!dirty && presentationFileInput.files[0]) await uploadPresentation(presentationFileInput.files[0]);
  } else if(form.id==='upload-form') {
    await uploadPresentation(form.elements.deck.files[0]);
  } else if (form.id==='name-form') {
    authName=values.name.trim();
    try {
      const response=await fetch(`api.php?action=name&name=${encodeURIComponent(authName)}`, {cache:'no-store'});
      const result=await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!result.exists && !result.registrationOpen) { toast('Der Name ist noch frei, aber die Registrierung ist geschlossen. Bitte wende dich an den Admin.',true); return; }
      authStep=result.exists?'login':'register'; render();
      root.querySelector('input[name="password"]')?.focus();
    } catch(error) { toast(error.message,true); }
  } else if (form.id==='auth-form' || form.id==='setup-form') {
    const action=form.id==='setup-form'?'setup':authStep;
    if (action !== 'login' && newPasswordError(values.password)) { toast(newPasswordError(values.password), true); return; }
    if (action!=='login' && values.password!==values.repeat) { toast('Die Kennwörter stimmen nicht überein.',true); return; }
    if(action==='register')values.isPresenter=values.isPresenter==='yes';
    await mutate(action, values, action==='register'?'Willkommen bei Mut zum Aluhut!':'Du bist angemeldet.', () => { tab=state.me.admin?'admin':action==='register'?'profile':'home'; showWords=action==='register'; });
  } else if(form.id==='change-password-form') {
    if (newPasswordError(values.newPassword)) { toast(newPasswordError(values.newPassword),true); return; }
    const previousName=state.me.name;
    await mutate('change-password',values,'Kennwort geändert. Melde dich jetzt mit deinem eigenen Kennwort an.',()=>{authName=previousName;authStep='login';showWords=false;tab='home';});
  } else if(form.id==='registration-pin-form') {
    await mutate('registration-pin',values,'Registrierungscode gespeichert.');
  } else if(form.id==='rating-form') {
    const raw=[values.score0,values.score1,values.score2];
    if(raw.some(v=>v!==undefined) && raw.some(v=>v===undefined)) { toast('Bitte bewerte alle drei Kategorien oder speichere nur Worttipps.',true); return; }
    await mutate('rate', {targetId:selectedId,scores:raw.every(v=>v===undefined)?null:raw.map(Number), guesses:[values.guess0,values.guess1,values.guess2]}, 'Deine Angaben sind gespeichert.');
  } else if(form.id==='present-form') await mutate('present',{targetId:values.targetId}, 'Der Vortrag ist jetzt für alle freigegeben.');
  else if(form.dataset.pool) await mutate('pools', {kind:form.dataset.pool,terms:values.terms.split(/\r?\n/)}, 'Begriffsliste gespeichert.', () => { delete poolDrafts[form.dataset.pool]; dirty=Object.keys(poolDrafts).length>0; });
});
modal.addEventListener('click', event => { if (event.target.closest('[data-close]')) modal.close(); });
modal.addEventListener('close', () => modal.replaceChildren());
modal.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const form=event.target, values=Object.fromEntries(new FormData(form));
  const feedback=modal.querySelector('[data-dialog-error]');
  feedback.hidden=true;
  feedback.textContent='';
  if (form.id==='reset-form' || form.id==='factory-reset-form') {
    const expected=form.id==='reset-form'?'ZURÜCKSETZEN':'ALLES LÖSCHEN';
    values.confirmation=values.confirmation.trim().toUpperCase();
    if (values.confirmation!==expected) { toast(`Bitte gib ${expected} ein.`,true); return; }
  }
  if(form.id==='admin-role-form') {
    await mutate('admin-role',{targetId:form.dataset.id,admin:form.dataset.admin==='true',expectedAdmin:form.dataset.expected==='true',adminPassword:values.adminPassword},'Rolle gespeichert. Die Person muss sich neu anmelden.',()=>{if(!state.me?.admin){selectedUserId=null;selectedId=null;tab='home';authStep='name';}});return;
  }
  if(form.id==='reset-user-password-form') {
    if (newPasswordError(values.temporaryPassword)) { toast(newPasswordError(values.temporaryPassword),true); return; }
    await mutate('reset-user-password',{...values,targetId:form.dataset.id},'Vorläufiges Kennwort gesetzt. Bitte teile es deinem Freund persönlich mit.');
  }
  if(form.id==='test-evening-form') await mutate('test-evening',values,'Testabend gestartet. Deine Freunde können sich jetzt anmelden.',()=>{tab='admin';selectedId=null;});
  if(form.id==='reset-form') await mutate('reset',values,'Alles zurückgesetzt. Alle Admin-Zugänge bleiben erhalten.',()=>{tab='admin'; selectedId=null;});
  if(form.id==='factory-reset-form') await mutate('factory-reset',values,'Vollständig zurückgesetzt. Richte jetzt deinen neuen Admin-Zugang ein.',()=>{tab='home'; selectedId=null; authStep='name'; authName=''; showWords=false; poolDrafts={};});
  if(form.id==='delete-form') await mutate('delete-user',{...values,targetId:form.dataset.id},'Benutzer und zugehörige Spielstände gelöscht.');
  if(form.id==='reveal-form') await mutate('reveal',values,'Der Abend ist geschlossen. Die Podeste warten auf ihre Enthüllung.',()=>{tab='results';ceremonyKind=null;});
});
window.addEventListener('beforeunload', event => { if(dirty) { event.preventDefault(); event.returnValue=''; } });
async function refresh() {
  if(busy || refreshing || document.hidden || (modal.open && state?.me?.admin)) return;
  refreshing=true;
  const revision=mutationRevision;
  try {
    const next=await api();
    if(busy || revision!==mutationRevision) return;
    syncQuestionAudio(next);
    syncOwnRecording(next);
    const fingerprint=JSON.stringify(next);
    const ceremonyChanged=next.ceremony?.revision!==state?.ceremony?.revision || next.event.generation!==state?.event.generation;
    if(ceremonyChanged)ceremonyKind=null;
    const electionChanged=next.election?.status!==state?.election?.status;
    const pizzaChanged=!!next.me?.pizzaRequired!==!!state?.me?.pizzaRequired || (!next.me?.admin && next.pizza?.enabled!==state?.pizza?.enabled);
    if(modal.open && !pizzaChanged)return;
    const forced=pizzaChanged || (state?.me && !next.me) || (!state?.event.revealed && next.event.revealed) || (electionChanged && !next.me?.admin) || (!!next.me?.recordingRequired!==!!state?.me?.recordingRequired) || (!!next.me?.admin!==!!state?.me?.admin) || next.event.generation!==state?.event.generation;
    if(dirty && !forced && next.me?.id===state.me?.id) {
      state.event.profileEditingOpen=next.event.profileEditingOpen;
      state.event.uploadsOpen=next.event.uploadsOpen;
      if(state.event.bingoOpen!==next.event.bingoOpen){
        state.event.bingoOpen=next.event.bingoOpen;
        const nav=root.querySelector('.bottom-nav');if(nav)nav.outerHTML=navigation();
      }
      if(state.me.presentation && next.me.presentation) {
        state.me.presentation.uploadLocked=next.me.presentation.uploadLocked;
        state.me.presentation.participationLocked=next.me.presentation.participationLocked;
      }
      applyPresentationAccess();
    }
    if(dirty && !forced && JSON.stringify(state.livePresentation)!==JSON.stringify(next.livePresentation)) { state.livePresentation=next.livePresentation; updateLivePanel(); }
    syncLandscape(next);
    if(fingerprint!==lastSnapshot && (!dirty || forced)) {
      if(forced) {
        dirty=false; poolDrafts={};
        if (!next.me) { authName=state.me?.name || ''; authStep=next.sessionExpired?'login':'name'; showWords=false; }
        if(next.me&&next.event.revealed) {tab='results';modal.close();}
        if(pizzaChanged){modal.close();tab='home';toast(next.me?.pizzaRequired?'Die Pizzabestellung ist geöffnet. Dein Wunsch ist gefragt.':!next.pizza?.enabled?'Die Pizzabestellung ist geschlossen.':'Deine Bestellung ist gespeichert.');}
        else if(electionChanged && next.me){modal.close();tab='home';selectedId=null;toast(next.election?.status==='voting'?'Die Moderatorwahl beginnt.':next.election?.winner?`${next.election.winner.name} übernimmt die Moderation.`:'Die Wahl wurde beendet.');}
        else toast(next.me?'Die Siegerehrung beginnt. Die Plätze werden gleich enthüllt.':next.sessionExpired?'Deine Sitzung ist abgelaufen. Melde dich einfach erneut an.':'Dein Zugang ist nicht mehr aktiv. Bitte melde dich erneut an.');
      }
      state=next; lastSnapshot=fingerprint; render();
    }
    const connection=document.querySelector('#stage-connection');if(connection)connection.textContent='Verbunden · aktualisiert sich automatisch';
    const landscapeConnection=landscapeDialog.querySelector('[data-landscape-connection]');if(landscapeConnection)landscapeConnection.textContent='Mit der Bühne verbunden';
    document.querySelectorAll('[data-remote-connection]').forEach(el=>el.textContent='Mit der Bühne synchronisiert');
  } catch { const connection=document.querySelector('#stage-connection');if(connection)connection.textContent='Verbindung unterbrochen · versuche erneut …';document.querySelectorAll('[data-remote-connection]').forEach(el=>el.textContent='Verbindung unterbrochen · Timer läuft lokal weiter');const landscapeConnection=landscapeDialog.querySelector('[data-landscape-connection]');if(landscapeConnection)landscapeConnection.textContent='Verbindung unterbrochen · letzte Folie'; }
  finally { refreshing=false; }
}
try { state=await api(); lastSnapshot=JSON.stringify(state); render(); }
catch(error) { root.innerHTML=`<main class="shell">${intro('VERBINDUNG FEHLGESCHLAGEN','Die Zentrale antwortet nicht.',error.message)}<button class="primary" id="retry">Erneut versuchen</button></main>`; document.querySelector('#retry').onclick=()=>location.reload(); }
let lastPoll=0;
setInterval(()=>{const now=Date.now();const delay=stageMode||state?.election?.status==='voting'||state?.livePresentation||state?.event.revealed&&!state?.ceremony?.complete?2000:5000;if(now-lastPoll>=delay){lastPoll=now;refresh();}},1000);
setInterval(updateCountdown,250);
setInterval(updateBingoSwitchButton,250);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});

function profile() {
  const p=state.me.presentation, locked=p.locked||state.event.revealed;
  const uploadLocked=locked||p.uploadLocked;
  const upload=p.upload, pending=['queued','processing'].includes(upload?.status);
  return `${intro('DEINE PERSÖNLICHE AKTE','Dein Profil & Vortrag.',`Ob auf der Bühne oder im Publikum: Du bewertest die anderen Vorträge und rätst Wörter${state.event.bingoOpen?' – und spielst Bingo':''}.`)}${ownRecordingCard()}<section class="card"><form id="profile-form"><fieldset ${locked?'disabled':''}><label>Deine Teilnahme<select name="isPresenter" ${p.participationLocked?'disabled':''}><option value="yes" ${p.isPresenter?'selected':''}>Ich halte einen Vortrag</option><option value="no" ${!p.isPresenter?'selected':''}>Ich bin im Publikum</option></select></label><fieldset id="presentation-details" ${p.isPresenter?'':'hidden'} ${state.event.profileEditingOpen?'':'disabled'}><label>Titel deines Vortrags<input name="title" maxlength="140" value="${e(p.title)}" placeholder="Die Wahrheit über …"></label><label>Kurze Beschreibung<textarea name="description" maxlength="1000" rows="4" placeholder="Worum geht es in deiner Theorie?">${e(p.description)}</textarea></label><p class="muted">Titel und Beschreibung sind für alle sichtbar. Bitte keine geheimen Wörter verraten. Du kannst auch einen Entwurf speichern.</p></fieldset><p class="muted" data-profile-access-note ${state.event.profileEditingOpen?'hidden':''}>Der Admin hat Änderungen an Titel und Beschreibung gesperrt.</p><button class="primary full">Profil speichern</button></fieldset></form>${locked?'<p>Der Abend wurde aufgelöst. Das Profil bleibt jetzt fest.</p>':'<p class="muted">Titel und Beschreibung kannst du bis zur Auflösung ändern. Die Teilnahmeart bleibt nach deinem ersten Start fest. Ein Wechsel würfelt deine Wörter nicht neu.</p>'}</section>${p.isPresenter?`<section class="card"><h2>Deine Präsentation</h2><p>Nur PDF-Dateien, höchstens 40 MiB (41.943.040 Bytes) und 60 Seiten. Die PDF wird direkt hochgeladen; PowerPoint-Dateien werden nicht unterstützt.</p>${upload?`<p class="upload-status" role="status">${upload.status==='ready'?`Bereit · ${upload.pages} Folien`:upload.status==='queued'?'PDF gespeichert · wartet auf Aufbereitung':upload.status==='processing'?'PDF-Folien werden aufbereitet …':e(upload.error)}</p>`:''}${!locked?`<form id="upload-form" ${state.event.uploadsOpen&&!uploadLocked?'':'hidden'}><button type="button" class="secondary full" data-action="choose-presentation" ${pending?'disabled':''}>PDF auswählen</button><p id="presentation-file-name" class="selected-file-name" role="status">${e(presentationFileInput.files[0]?.name || 'Noch keine Datei ausgewählt.')}</p>${!pending?'<label class="file-picker-alternative" for="presentation-file">Dateiauswahl alternativ öffnen</label><a class="file-picker-alternative" href="/presentation-upload">Separate Uploadseite öffnen</a>':''}<p class="muted">Die PDF wird nach der Auswahl automatisch hochgeladen. Der Upload ersetzt die vorhandene Präsentation.</p><button id="upload-retry" class="primary full" ${presentationFileInput.files.length?'':'hidden'} ${pending?'disabled':''}>Upload erneut versuchen</button></form>`:''}${!locked?`<p class="muted" data-upload-live-note ${uploadLocked?'':'hidden'}>Dein Vortrag läuft gerade. Für eine neue Datei muss der Admin ihn kurz pausieren.</p>`:''}<p class="muted" data-upload-access-note ${state.event.uploadsOpen?'hidden':''}>Der Admin hat Datei-Uploads gesperrt.</p>${upload?.status==='ready'?`<details><summary>Erste Folie kontrollieren</summary><img class="slide-image" src="slide.php?upload=${e(upload.id)}&amp;page=1" alt="Vorschau der ersten Folie"></details>`:''}<p class="muted">${p.ready?'Datei und Profil sind startbereit. Nach abgeschlossener Moderatorwahl kann der Admin deinen Vortrag freigeben.':'Vor dem Start brauchst du Titel, Beschreibung und eine fertig aufbereitete Datei.'}</p></section>${words()}`:''}`;
}
function slideMarkup(live) {
  return `<figure class="live-slide">${live.demoText!==null?`<div class="demo-slide"><h2>${e(live.title)}</h2><p>${e(live.demoText)}</p></div>`:`<img class="slide-image" src="slide.php?upload=${e(live.uploadId)}&amp;page=${live.slide}&amp;run=${e(live.runId)}" alt="Folie ${live.slide} von ${live.pages}: ${e(live.title)}">`}${annotationMarkup(live)}<figcaption>${e(live.title)} · Folie ${live.slide} / ${live.pages}</figcaption></figure>`;
}
function ownRemoteActive() {
  return !state?.me?.admin && tab==='talks' && !remoteOverview && state?.livePresentation?.userId===state?.me?.id && (!selectedId || selectedId===state.me.id);
}
function countdownText(ms) {
  const seconds=Math.ceil(ms/1000),absolute=Math.abs(seconds);
  return (seconds<0?'+':'')+String(Math.floor(absolute/60)).padStart(2,'0')+':'+String(absolute%60).padStart(2,'0');
}
function countdownRemaining(timer) {
  return timer.remainingMs-(timer.startedAtMs===null?0:serverClock.epoch+performance.now()-serverClock.mono-timer.startedAtMs);
}
function stageCountdown(live) {
  return `<div class="stage-countdown" data-countdown><span data-countdown-label>Restzeit</span><strong data-countdown-time>${countdownText(countdownRemaining(live.timer))}</strong><small data-countdown-state></small></div>`;
}
function presentationRemote(live) {
  const timer=live.timer,running=timer.startedAtMs!==null,questionActive=!!live.questions?.active;
  return `<section class="presentation-remote" aria-label="${state.me.admin?'Fernbedienung für den laufenden Vortrag':'Fernbedienung für deinen Vortrag'}"><div class="remote-dial" data-countdown><svg viewBox="0 0 180 180" aria-hidden="true"><circle class="dial-track" cx="90" cy="90" r="82"/><circle class="dial-progress" data-countdown-ring cx="90" cy="90" r="82" pathLength="100" stroke-dasharray="100"/></svg><div class="remote-time"><strong data-countdown-time>${countdownText(countdownRemaining(timer))}</strong><span data-countdown-label>Verbleibende Zeit</span><small data-countdown-state>${running?'Läuft':'Pausiert'}</small></div></div><div class="remote-timer-tools"><label>Dauer<select data-timer-duration aria-label="Vortragsdauer" ${running||questionActive?'disabled':''}>${Array.from({length:15},(_,i)=>i+1).map(n=>`<option value="${n*60}" ${timer.durationSeconds===n*60?'selected':''}>${n} Min.</option>`).join('')}</select></label>${button(running?'Pause':timer.remainingMs===timer.durationSeconds*1000?'Start':'Weiter',running?'timer-pause':'timer-start','secondary',questionActive?'disabled':'')}${button(icon('reset'),'timer-reset','secondary remote-reset',`aria-label="Timer zurücksetzen" title="Timer zurücksetzen" ${questionActive?'disabled':''}`)}</div>${questionPanel(live,true)}<div class="remote-title"><p>${state.me.admin?'DU STEUERST DEN VORTRAG':'DU PRÄSENTIERST GERADE'}</p><h1>${e(live.title)}</h1></div><div class="remote-page"><span>${state.me.admin?`Präsentation von ${e(live.name)}`:'Deine Präsentation'}</span><strong>Folie ${live.slide} / ${live.pages}</strong></div><div class="remote-slide-controls">${button(icon('left')+'<span>Zurück</span>','slide-prev','remote-prev',`aria-label="Vorherige Folie" ${live.slide<=1?'disabled':''}`)}${button(icon('right')+'<span>Weiter</span>','slide-next','remote-next',`aria-label="Nächste Folie" ${live.slide>=live.pages?'disabled':''}`)}</div><p class="remote-connection" data-remote-connection>Mit der Bühne synchronisiert</p></section>`;
}
function updateCountdown() {
  updateQuestionCooldown();
  const live=state?.livePresentation;const timer=live?.timer;if(!timer)return;
  const q=live.questions?.active;
  document.querySelectorAll('[data-question-time]').forEach(el=>el.textContent=q?questionTime(serverClock.epoch+performance.now()-serverClock.mono-q.startedAtMs):'');
  syncAnnotations(live);
  const remaining=countdownRemaining(timer),expired=remaining<=0;
  document.querySelectorAll('[data-countdown]').forEach(el=>el.classList.toggle('timer-overtime',expired));
  document.querySelectorAll('[data-countdown-time]').forEach(el=>el.textContent=countdownText(remaining));
  document.querySelectorAll('[data-countdown-label]').forEach(el=>el.textContent=expired?'Überzeit':'Verbleibende Zeit');
  document.querySelectorAll('[data-countdown-state]').forEach(el=>el.textContent=live.questions?.active?'Zwischenfrage':timer.startedAtMs===null?'Pausiert':'Läuft');
  document.querySelectorAll('[data-countdown-ring]').forEach(el=>el.setAttribute('stroke-dashoffset',String(100-100*Math.max(0,Math.min(1,remaining/(timer.durationSeconds*1000))))));
}
function applyPresentationAccess() {
  const details=document.querySelector('#presentation-details');
  if(details)details.disabled=!state.event.profileEditingOpen;
  const note=document.querySelector('[data-profile-access-note]');
  if(note)note.hidden=state.event.profileEditingOpen;
  const upload=document.querySelector('#upload-form');
  if(upload)upload.hidden=!state.event.uploadsOpen||state.me.presentation.uploadLocked;
  const liveNote=document.querySelector('[data-upload-live-note]');
  if(liveNote)liveNote.hidden=!state.me.presentation.uploadLocked;
  const participation=document.querySelector('#profile-form select[name=isPresenter]');
  if(participation)participation.disabled=state.me.presentation.participationLocked;
  const uploadNote=document.querySelector('[data-upload-access-note]');
  if(uploadNote)uploadNote.hidden=state.event.uploadsOpen;
  if(!state.event.uploadsOpen){presentationFileInput.disabled=true;presentationFileInput.value='';}
  else {const p=state.me?.presentation;presentationFileInput.disabled=!p?.isPresenter||p.uploadLocked||state.event.revealed||['queued','processing'].includes(p.upload?.status);}
}
function questionRulesAdmin() {
  const rules=state.event.questionRules||{limit:3,requestCooldownSeconds:30,rejectionCooldownSeconds:60};
  return `<form id="question-rules-form"><h3>Kontingent & Sperrzeiten</h3><label>Fragen pro Person und Vortrag<input type="number" name="limit" min="1" max="100" step="1" required value="${rules.limit}"></label><label>Sperrzeit ab Anmeldung / bei Rücknahme (Sekunden)<input type="number" name="requestCooldownSeconds" min="0" max="3600" step="1" required value="${rules.requestCooldownSeconds}"></label><label>Sperrzeit ab Ablehnung (Sekunden)<input type="number" name="rejectionCooldownSeconds" min="0" max="3600" step="1" required value="${rules.rejectionCooldownSeconds}"></label><p class="muted">Nur angenommene Fragen verbrauchen das Kontingent. Rücknahmen und Ablehnungen zählen nicht. Änderungen gelten sofort, auch für laufende Sperrzeiten. Bei zwei Sperren gilt die längere. 0 Sekunden deaktiviert die jeweilige Sperre. Pausieren und Neustarten desselben Vortrags füllt das Kontingent nicht auf.</p><button class="primary full" type="submit">Fragenregeln speichern</button></form>`;
}
function presentationAccessAdmin() {
  return `<section class="card presentation-access" data-bingo-settings><h2>Bingo</h2><p>${state.event.bingoOpen?'Für alle Gäste erlaubt.':'Für alle Gäste gesperrt und in der App ausgeblendet.'} Karten und Markierungen bleiben beim Aus- und Einschalten erhalten.</p>${button(state.event.bingoOpen?'Sperren':'Erlauben','toggle-bingo','secondary full',`aria-label="Bingo ${state.event.bingoOpen?'sperren':'erlauben'}"`)}</section><section class="card presentation-access"><h2>Zwischenfragen & Zeichnen</h2><p>${state.event.questionsOpen?'Für alle Gäste erlaubt.':'Für alle Gäste gesperrt.'} Beim Sperren werden offene Anfragen geschlossen, eine aktive Frage abgebrochen und Zeichnungen gelöscht. Der Vortragstimer wird gegebenenfalls fortgesetzt.</p>${button(state.event.questionsOpen?'Sperren':'Erlauben','toggle-questions','secondary full')}${questionRulesAdmin()}</section><section class="card presentation-access"><h2>Freigaben für Vorträge</h2><p>Diese beiden Regeln gelten für alle Gäste unabhängig voneinander.</p>${[['profile','Titel & Beschreibung','profileEditingOpen','toggle-profile-editing'],['uploads','Datei-Uploads & neue Versionen','uploadsOpen','toggle-uploads']].map(([kind,label,key,action])=>`<div class="access-row"><div><h3>${label}</h3><p>${state.event[key]?'Erlaubt':'Vom Admin gesperrt'}</p></div>${button(state.event[key]?'Sperren':'Erlauben',action,'secondary',`aria-label="${label} ${state.event[key]?'sperren':'erlauben'}"`)}</div>`).join('')}<p class="muted">Nach der Auflösung bleiben Änderungen geschlossen. Während eines laufenden Vortrags ist dessen Dateiaustausch zusätzlich gesperrt. Bereits angenommene Dateien werden weiter aufbereitet.</p></section>`;
}
function livePanel(control=false) {
  const live=state.livePresentation;if(!live)return '';
  const own=live.userId===state.me.id;
  if(control && (own||state.me.admin)) return presentationRemote(live)+(state.me.admin?`<details class="admin-slide-preview"><summary>Aktuelle Folie anzeigen</summary>${slideMarkup(live)}</details>`:'');
  if(own||state.me.admin)return '';
  const follow=viewingChoices.get(live.runId)==='phone';
  return `<section class="card live-panel"><div class="section-heading"><strong>Live · ${e(live.name)}</strong>${badge('Folie '+live.slide+' / '+live.pages,'green')}</div>${questionPanel(live)}${follow?slideMarkup(live):''}${button('Querformat öffnen','landscape-open','secondary full landscape-open-button')}${button(follow?'Ich schaue auf dem TV':'Folien auf dem Handy mitverfolgen',follow?'follow-tv':'follow-phone','text-button full')}</section>`;
}
function canWatchLandscape(next) {
  return !stageMode && next?.me && !next.me.admin && !next.me.passwordChangeRequired
    && !next.event.revealed && next.election?.status!=='voting'
    && next.livePresentation && next.livePresentation.userId!==next.me.id;
}
function openLandscape() {
  if(!canWatchLandscape(state) || landscapeDialog.open)return;
  viewingChoices.set(state.livePresentation.runId,'phone');
  updateLivePanel();
  landscapeOwner=state.me.id;landscapeScroll=window.scrollY;landscapeSlideKey='';
  landscapeDialog.innerHTML=`<div class="landscape-frame"><header class="landscape-toolbar"><div class="landscape-heading"><strong data-landscape-speaker></strong><span data-landscape-title></span></div>${stageCountdown(state.livePresentation)}${questionClock(state.livePresentation)}<button type="button" class="landscape-close" data-landscape-close autofocus aria-label="Querformat schließen und zur App zurückkehren">${icon('exit')}<span>Zurück</span></button></header><div class="landscape-question" data-landscape-question></div><div class="landscape-slide" data-landscape-slide></div><footer class="landscape-footer"><strong data-landscape-page></strong><span data-landscape-connection role="status">Mit der Bühne verbunden</span></footer></div>`;
  document.body.classList.add('landscape-open');
  landscapeDialog.showModal();
  questionUiKey='';syncLandscape(state);updateCountdown();
}
function syncLandscape(next) {
  if(!landscapeDialog.open)return;
  if(!canWatchLandscape(next) || next.me.id!==landscapeOwner){landscapeDialog.close();return;}
  const live=next.livePresentation;
  viewingChoices.set(live.runId,'phone');
  landscapeDialog.querySelector('[data-landscape-speaker]').textContent=`Live · ${live.name}`;
  landscapeDialog.querySelector('[data-landscape-title]').textContent=live.title;
  landscapeDialog.querySelector('[data-landscape-page]').textContent=`Folie ${live.slide} / ${live.pages}`;
  const key=JSON.stringify([live.runId,live.uploadId,live.slide,live.pages,live.title,live.demoText]);
  if(key!==landscapeSlideKey){
    landscapeDialog.querySelector('[data-landscape-slide]').innerHTML=slideMarkup(live);
    landscapeSlideKey=key;activeStroke=null;
  }
  syncQuestionViewer(live);
  syncAnnotations(live);
}
function updateLivePanel() {
  for(const panel of document.querySelectorAll('[data-live-panel]')) panel.innerHTML=livePanel(state.me.admin||ownRemoteActive()||(tab==='talks'&&selectedId===state.me.id));
  updateCountdown();syncAnnotations();
}
function maybeAskViewing() {
  const live=state.livePresentation;
  if(stageMode||landscapeDialog.open||!live||state.me.admin||live.userId===state.me.id||viewingChoices.has(live.runId)||modal.open||dirty)return;
  viewingChoices.set(live.runId,'tv');
  showDialog(`<h2>${e(live.name)} präsentiert.</h2><p>Möchtest du die Folien gleichzeitig auf deinem Handy mitverfolgen oder schaust du auf den Fernseher? Bewerten und Wörter raten kannst du in beiden Fällen.</p><button type="button" class="primary full" id="view-landscape">Direkt im Querformat ansehen</button><div class="dialog-actions"><button class="secondary" id="view-phone">Auf dem Handy</button><button class="secondary" data-close>Ich schaue auf den TV</button></div>`);
  modal.querySelector('#view-phone').onclick=()=>{viewingChoices.set(live.runId,'phone');modal.close();updateLivePanel();};
  modal.querySelector('#view-landscape').onclick=()=>{modal.close();openLandscape();};
}
async function uploadPresentation(file) {
  if(busy) return;
  if(!file){toast('Bitte wähle eine PDF mit höchstens 40 MiB und 60 Seiten aus.',true);return;}
  const retry=document.querySelector('#upload-retry');
  if(dirty){if(retry)retry.hidden=false;toast('Bitte speichere zuerst dein Profil. Danach kannst du den Upload starten.',true);return;}
  const format=file.name.split('.').pop().toLowerCase();
  if(format!=='pdf'||file.size>41943040||file.size<5){toast('Erlaubt sind nur PDF-Dateien mit höchstens 40 MiB und 60 Seiten. PowerPoint-Dateien werden nicht unterstützt.',true);return;}
  busy=true;mutationRevision++;document.body.classList.add('saving');
  presentationFileInput.disabled=true;
  if(retry){retry.hidden=true;retry.disabled=true;}
  const label=document.querySelector('#presentation-file-name');
  if(label)label.textContent=`${file.name} wird hochgeladen …`;
  try {
    const response=await fetch('upload.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':state.csrf,'X-File-Type':format,},body:file});
    let result;try{result=await response.json();}catch{throw Error('Der Upload wurde abgebrochen. Bitte versuche es erneut.');}
    if(!response.ok)throw Error(result.error||'Der Upload ist fehlgeschlagen.');
    presentationFileInput.value='';state=result;lastSnapshot=JSON.stringify(state);render();toast('PDF gespeichert. Die Folien werden jetzt aufbereitet.');
  }catch(error){
    if(label)label.textContent=`${file.name}: ${error.message}`;
    if(retry){retry.hidden=false;retry.disabled=false;}
    toast(error.message,true);
  }finally{busy=false;document.body.classList.remove('saving');applyPresentationAccess();}
}
presentationFileInput.addEventListener('change', () => {
  const file=presentationFileInput.files[0];
  if(file && (file.name.split('.').pop().toLowerCase()!=='pdf' || file.size>41943040 || file.size<5)) {
    presentationFileInput.value='';
    toast('Erlaubt sind nur PDF-Dateien mit höchstens 40 MiB und 60 Seiten. PowerPoint-Dateien werden nicht unterstützt.',true);
  }
  const label=document.querySelector('#presentation-file-name');
  if(label)label.textContent=presentationFileInput.files[0]?.name || 'Noch keine Datei ausgewählt.';
  const retry=document.querySelector('#upload-retry');if(retry)retry.hidden=true;
  if(presentationFileInput.files[0])void uploadPresentation(presentationFileInput.files[0]);
});

function questionTime(ms) {
  const s=Math.max(0,Math.floor(ms/1000));return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}
function questionClock(live) {
  const q=live.questions?.active;
  return `<div class="question-clock" data-question-clock ${q?'':'hidden'}><span>Fragezeit</span><strong data-question-time>${q?questionTime(serverClock.epoch+performance.now()-serverClock.mono-q.startedAtMs):''}</strong></div>`;
}
function qButton(label,action,id='',extra='') {
  return `<button type="button" class="secondary" data-question-action="${action}" data-question-id="${e(id)}" ${extra}>${label}</button>`;
}
function questionPanel(live,control=false,compact=false) {
  if(live.questions?.enabled===false)return compact?'':'<p class="muted">Zwischenfragen und Zeichnen sind vom Admin gesperrt.</p>';
  const qs=live.questions||{queue:[],active:null},q=qs.active,mine=q?.askerId===state.me.id,pending=qs.queue.find(x=>x.askerId===state.me.id);
  let content=q?`<div class="question-now"><strong>${e(q.name)} fragt gerade</strong>${questionClock(live)}</div>`:'';
  if(!control&&qs.allowance)content=`<p class="question-allowance" role="status"><strong>Noch ${qs.allowance.remaining} von ${qs.allowance.limit} Fragen</strong> für diesen Vortrag · ${qs.allowance.used} angenommen</p>`+content;
  if(mine) content+=`<div class="question-actions">${qButton('Befriedigende Antwort','question-finish',q.id,'data-result="satisfied"')}${qButton('Nicht befriedigend','question-finish',q.id,'data-result="unsatisfied"')}</div>${compact?'':'<p class="muted">Zum Zeichnen auf der Folie öffne das Querformat.</p>'}`;
  if(control){
    if(q&&state.me.admin)content+=qButton('Frage abbrechen','question-abort',q.id);
    content+=`<details class="question-queue" ${qs.queue.length?'open':''}><summary>Warteschlange · ${qs.queue.length}</summary>${qs.queue.map((item,i)=>`<div class="question-waiting"><span>${i+1}. ${e(item.name)}${item.allowance?`<small> · noch ${item.allowance.remaining} von ${item.allowance.limit} Fragen</small>`:''}</span><div class="question-decision">${qButton('Annehmen','question-accept',item.id,q||item.allowance?.remaining===0?'disabled':'')}${qButton('Ablehnen','question-reject',item.id)}</div></div>`).join('')||'<p>Keine offenen Anfragen.</p>'}</details>`;
  }else if(pending){
    content+=`<p>Deine Anfrage wartet · Position ${qs.queue.indexOf(pending)+1}</p>${qButton('Anfrage zurückziehen','question-cancel',pending.id)}`;
  }else if(!mine){
    const seconds=questionCooldownSeconds(qs.requestAvailableAtMs);
    const exhausted=qs.allowance?.remaining===0;
    content+=qButton(exhausted?'Fragenkontingent aufgebraucht':seconds?`Neue Frage in ${seconds} Sekunden`:'Zwischenfrage anmelden','question-request','',seconds||exhausted?'disabled':'');
  }
  return `<section class="question-panel" aria-label="Zwischenfragen">${!control?`<p data-question-rejected role="status" ${qs.requestRejectedUntilMs>serverNow()?'':'hidden'}>Deine Anfrage wurde abgelehnt. Du kannst nach Ablauf der Sperrzeit eine neue Frage anmelden.</p>`:''}${content}<p class="question-error" role="alert">${e(questionError)}</p></section>`;
}
function questionCooldownSeconds(availableAt){return Math.max(0,Math.ceil(((availableAt||0)-serverNow())/1000));}
function updateQuestionCooldown(){
  const seconds=questionCooldownSeconds(state?.livePresentation?.questions?.requestAvailableAtMs);
  const rejectedUntil=state?.livePresentation?.questions?.requestRejectedUntilMs||0;
  const exhausted=state?.livePresentation?.questions?.allowance?.remaining===0;
  document.querySelectorAll('[data-question-rejected]').forEach(el=>{el.hidden=rejectedUntil<=serverNow();});
  document.querySelectorAll('[data-question-action="question-request"]').forEach(el=>{
    el.disabled=seconds>0||exhausted;
    el.textContent=exhausted?'Fragenkontingent aufgebraucht':seconds?`Neue Frage in ${seconds} Sekunden`:'Zwischenfrage anmelden';
  });
}
function questionStatsCard(stats={}) {
  const s=stats||{},row=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<section class="card"><h2>Zwischenfragen in Zahlen</h2><dl class="account-facts">${row('Fragen gestellt',s.asked||0)}${row('Fragen erhalten',s.received??s.sessions??0)}${row('Fragen beantwortet',s.answered||0)}${row('Befriedigende Antworten',s.satisfied||0)}${row('Nicht befriedigende Antworten',s.unsatisfied||0)}${row('Abgebrochene Fragen im eigenen Vortrag',s.aborted||0)}${row('Gesamte Zeit der Fragen an andere',s.askedDurationMs==null?(s.asked?'Nicht erfasst':'00:00'):questionTime(s.askedDurationMs))}${row('Gesamte Fragezeit im eigenen Vortrag',questionTime(s.durationMs||0))}${row('Durchschnittliche Fragezeit',questionTime(s.sessions?s.durationMs/s.sessions:0))}${row('Längste Frage',questionTime(s.maxDurationMs||0))}</dl><p class="muted">Angenommene Fragen zählen als gestellt. Beide Antwortbewertungen zählen als beantwortet; Abbrüche nicht. Zeitwerte enthalten auch beendete, abgebrochene Fragen.</p></section>`;
}
function questionHistoryCard(name) {
  const rows=(state.questionHistory||[]).filter(r=>r.asker===name||r.presenter===name);
  const labels={satisfied:'Befriedigend',unsatisfied:'Nicht befriedigend',aborted:'Abgebrochen'};
  return rows.length?`<section class="card"><h2>Frageverlauf</h2><p class="muted">Aus den letzten 100 abgeschlossenen Fragen des Abends.</p>${rows.map(r=>`<p><strong>${e(r.asker)} → ${e(r.presenter)}</strong><br>${labels[r.result]} · ${questionTime(r.durationMs)}</p>`).join('')}</section>`:'';
}
function syncQuestionViewer(live) {
  const el=landscapeDialog.querySelector('[data-landscape-question]');if(!el)return;
  const q=live.questions?.active,mine=q?.askerId===state.me.id;
  const key=JSON.stringify([live.questions?.enabled,live.questions?.queue,live.questions?.requestAvailableAtMs,live.questions?.requestRejectedUntilMs,live.questions?.allowance,q?.id,state.me.id,questionError]);
  if(key!==questionUiKey){
    el.innerHTML=questionPanel(live,false,true)+(mine?`<div class="drawing-colors" role="group" aria-label="Zeichenfarbe">${Object.entries(questionColors).map(([color,label])=>`<button type="button" class="drawing-color color-${color}" data-drawing-color="${color}" aria-label="${label}" aria-pressed="${color===drawingColor}"><span aria-hidden="true"></span>${label}</button>`).join('')}<small>Mit Finger oder Stift auf der Folie zeichnen</small></div>`:'');
    questionUiKey=key;
  }
  const clock=landscapeDialog.querySelector('.landscape-toolbar [data-question-clock]');if(clock)clock.hidden=!q;
}
async function questionMutation(action,body={}) {
  if(busy)return;busy=true;mutationRevision++;questionError='';
  try{
    const next=await api(action,{runId:state.livePresentation?.runId,...body});
    if(dirty&&next.me?.id===state.me?.id){state.livePresentation=next.livePresentation;updateLivePanel();syncLandscape(next);}
    else{state=next;lastSnapshot=JSON.stringify(next);render();}
  }catch(error){questionError=error.message;if(!landscapeDialog.open)toast(error.message,true);}
  finally{busy=false;if(state.livePresentation)syncQuestionViewer(state.livePresentation);refresh();}
}
// Both the regular app and the independent landscape dialog use these actions.
// Strokes are bounded, normalized coordinates, never arbitrary SVG or HTML.
function annotationMarkup(live){
  return `<svg class="question-ink" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="Markierungen zur aktuellen Frage"><g data-saved-ink></g><g data-draft-ink></g></svg>`;
}
function inkPolyline(stroke){
  const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
  line.setAttribute('points',stroke.points.map(p=>p.join(',')).join(' '));
  line.setAttribute('stroke',Object.hasOwn(questionColors,stroke.color)?stroke.color:'red');
  line.setAttribute('fill','none');line.setAttribute('stroke-width','4');line.setAttribute('stroke-linecap','round');line.setAttribute('stroke-linejoin','round');line.setAttribute('vector-effect','non-scaling-stroke');
  return line;
}
function syncAnnotations(live=state?.livePresentation){
  if(!live)return;
  const q=live.questions?.active,strokes=live.questions?.strokes||[];
  const key=JSON.stringify([live.runId,live.slide,q?.id,strokes]);
  document.querySelectorAll('.question-ink').forEach(svg=>{
    const figure=svg.closest('.live-slide'),img=figure.querySelector('img'),media=img||figure.querySelector('.demo-slide');if(!media)return;
    // client dimensions remain unrotated; SVG's inverse screen matrix handles the
    // virtual landscape transform for pointer coordinates.
    let w=media.clientWidth,h=media.clientHeight;
    if(img&&img.naturalWidth){const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);w=img.naturalWidth*scale;h=img.naturalHeight*scale;}
    svg.style.width=w+'px';svg.style.height=h+'px';svg.style.left=(media.offsetLeft+(media.clientWidth-w)/2)+'px';svg.style.top=(media.offsetTop+(media.clientHeight-h)/2)+'px';
    svg.classList.toggle('can-draw',!!q&&q.askerId===state.me?.id&&landscapeDialog.open&&landscapeDialog.contains(svg));
    svg.toggleAttribute('hidden',!q);
    if(svg.dataset.inkKey!==key){svg.querySelector('[data-saved-ink]').replaceChildren(...strokes.map(inkPolyline));svg.dataset.inkKey=key;}
    if(activeStroke&&(activeStroke.questionId!==q?.id||activeStroke.slide!==live.slide||activeStroke.runId!==live.runId))activeStroke=null;
    if(!activeStroke)svg.querySelector('[data-draft-ink]').replaceChildren();
  });
}
function inkPoint(svg,event){
  const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return [Math.round(Math.max(0,Math.min(1000,point.x))),Math.round(Math.max(0,Math.min(1000,point.y)))];
}
landscapeDialog.addEventListener('pointerdown',event=>{
  const svg=event.target.closest('.question-ink.can-draw');if(!svg||busy||activeStroke||!event.isPrimary||event.button!==0)return;
  event.preventDefault();svg.setPointerCapture(event.pointerId);
  const live=state.livePresentation;
  activeStroke={svg,pointerId:event.pointerId,questionId:live.questions.active.id,runId:live.runId,slide:live.slide,revision:live.revision,strokeId:crypto.randomUUID().replaceAll('-',''),color:drawingColor,points:[inkPoint(svg,event)]};
});
landscapeDialog.addEventListener('pointermove',event=>{
  if(!activeStroke||activeStroke.pointerId!==event.pointerId)return;
  event.preventDefault();const s=activeStroke;if(s.points.length>=256)return;
  s.points.push(inkPoint(s.svg,event));s.svg.querySelector('[data-draft-ink]').replaceChildren(inkPolyline(s));
});
landscapeDialog.addEventListener('pointerup',event=>{
  if(!activeStroke||activeStroke.pointerId!==event.pointerId)return;
  const s=activeStroke;activeStroke=null;
  if(s.points.length===1)s.points.push(s.points[0]);
  questionMutation('question-draw',{questionId:s.questionId,runId:s.runId,slide:s.slide,revision:s.revision,strokeId:s.strokeId,color:s.color,points:s.points,view:'landscape'});
});
landscapeDialog.addEventListener('pointercancel',()=>{activeStroke=null;syncAnnotations();});
window.addEventListener('resize',()=>syncAnnotations());
document.addEventListener('load',event=>{if(event.target.matches?.('.slide-image'))syncAnnotations();},true);
document.addEventListener('click',event=>{
  const color=event.target.closest('[data-drawing-color]');
  if(color){drawingColor=color.dataset.drawingColor;landscapeDialog.querySelectorAll('[data-drawing-color]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.drawingColor===drawingColor)));return;}
  const b=event.target.closest('[data-question-action]');if(!b)return;
  questionMutation(b.dataset.questionAction,{questionId:b.dataset.questionId,...(b.dataset.result?{result:b.dataset.result}:{})});
});

function adminRoleControl(p){
  if(p.demo)return '';
  const last=p.admin&&state.adminUsers.filter(u=>u.admin).length===1;
  const locked=last||state.election?.status==='voting'||state.event.currentId===p.id||(!p.admin&&p.passwordChangeRequired);
  return `<section class="card admin-role-control"><h2>Admin-Rechte</h2><label class="election-checkbox"><input type="checkbox" data-admin-role="${p.id}" ${p.admin?'checked':''} ${locked?'disabled':''}>Voller Admin-Zugang</label><p>Alle Admins haben dieselben Rechte, auch für Rechtevergabe und vollständigen Systemreset. Ein Rollenwechsel beendet alle bisherigen Sitzungen dieses Kontos.</p>${last?'<p class="muted">Der letzte Admin kann seine Rechte nicht abgeben.</p>':state.election?.status==='voting'?'<p class="muted">Während der Moderatorwahl bleiben die Rollen fest.</p>':state.event.currentId===p.id?'<p class="muted">Bitte zuerst den laufenden Vortrag pausieren.</p>':!p.admin&&p.passwordChangeRequired?'<p class="muted">Zuerst muss die Person ihr vorläufiges Kennwort ändern.</p>':''}</section>`;
}
function recordingAdmin() {
  const people=state.recordingUsers||[],records=state.questionAudio?.recordings||[],missing=people.filter(p=>!p.recording_id);
  const controls=s=>`<div class="sound-slot-actions"><button class="text-button" data-recording-preview="${s.id}">Anhören</button><button class="text-button danger-text" data-recording-delete="${s.id}">Löschen</button></div><label class="sound-enabled-toggle"><input type="checkbox" data-recording-enabled="${s.id}" ${s.enabled?'checked':''}>Im Zufallspool aktiv</label>`;
  return `<section class="card recording-library"><h2>Stimmen deiner Gäste</h2><p><strong>${people.length-missing.length} von ${people.length} haben aufgenommen · ${missing.length} fehlen noch</strong></p><p>Jeder Spieler nimmt höchstens ${state.recordingPhrases?.maxSeconds||5} Sekunden auf. Bestätigte Aufnahmen sind sofort aktiv. Deaktivieren nimmt einen Sound nur aus dem Pool; Löschen verlangt vom betroffenen Spieler eine neue Aufnahme.</p>${missing.length?`<details open><summary>Hier fehlt noch eine Stimme</summary>${missing.map(p=>`<div class="sound-slot"><strong>${e(p.name)}</strong><span>Aufnahme fehlt</span><button class="secondary" data-recording-remind="${e(p.id)}">Hinweis kopieren</button></div>`).join('')}</details>`:'<p>Alle Akten sind vollständig.</p>'}<div class="sound-slots">${people.filter(p=>p.recording_id).map(p=>{const s=records.find(r=>r.id===p.recording_id);return s?`<div class="sound-slot"><strong>${e(p.name)}</strong><p>${(s.durationMs/1000).toLocaleString('de-DE',{maximumFractionDigits:2})} Sekunden · ${s.enabled?'Aktiv':'Deaktiviert'}</p>${controls(s)}</div>`:'';}).join('')}</div><details><summary>Archivierte Aufnahmen (${records.filter(s=>s.archived||s.adminOwner).length})</summary><p>Beim Abendreset bleiben Aufnahme, ursprünglicher Name und Auswahl erhalten. Ein neu registrierter Spieler nimmt selbst auf. Das Archiv ist auf insgesamt 200 Aufnahmen begrenzt.</p>${records.filter(s=>s.archived||s.adminOwner).map(s=>`<div class="sound-slot"><strong>${e(s.name)}</strong><p>${(s.durationMs/1000).toLocaleString('de-DE')} Sekunden · ${s.adminOwner?'jetzt Admin-Konto':'früherer Abend'}</p>${controls(s)}</div>`).join('')}</details></section>`;
}
function soundAdmin() {
  return `<section class="card"><h2>Lautstärke beim Probehören</h2>${audioNormalizationControl()}<p class="muted">Leise Aufnahmen werden angehoben, laute abgesenkt. Die Originaldateien bleiben unverändert. Die Bühne hat denselben Schalter; beide Ansichten starten mit aktiviertem Ausgleich.</p></section>${recordingAdmin()}<details open class="card sound-library"><summary>Vorhandene Admin-Sounds · bisherige Bibliothek</summary><p>Diese Dateien bleiben erhalten und nehmen bei aktivierter Checkbox weiterhin am Zufallspool teil. Deaktiviere sie, wenn nur die neuen Spieleraufnahmen erklingen sollen.</p><p>Bis zu zehn MP3- oder WAV-Dateien, jeweils höchstens 3 MB und 15 Sekunden. WAV: unkomprimiertes PCM, 8/16 Bit, Mono/Stereo. Nach der Auswahl wird der Sound hochgeladen und der gewählte Platz ersetzt.</p><p>Öffne auf dem TV die Bühne und klicke dort einmal auf „Sounds aktivieren“. Jede neue Anfrage erhält einen zufälligen Sound. Bei mehreren Anfragen laufen die Sounds nacheinander.</p><p><strong>${state.questionAudio?.sounds.filter(s=>s.enabled).length||0} von ${state.questionAudio?.sounds.length||0} hochgeladenen Sounds aktiv</strong></p><div class="sound-slots">${Array.from({length:10},(_,i)=>{
    const slot=i+1,s=state.questionAudio?.sounds.find(s=>s.slot===slot);
    return `<div class="sound-slot"><div><strong>Sound ${slot}</strong><p>${s?`${e(s.name)} · ${(s.durationMs/1000).toLocaleString('de-DE',{maximumFractionDigits:1})} s`:'Noch frei'}</p></div>${s?`<label class="sound-enabled-toggle"><input type="checkbox" data-sound-enabled="${slot}" ${s.enabled?'checked':''} aria-label="Sound ${slot} für Zufallsauswahl aktiv">Für Zufallsauswahl aktiv</label>`:''}<div class="sound-slot-actions"><button type="button" class="secondary" data-sound-upload="${slot}" aria-label="Sound ${slot} ${s?'ersetzen':'hochladen'}">${s?'Ersetzen':'Hochladen'}</button>${s?`<button type="button" class="text-button" data-sound-preview="${slot}" aria-label="Sound ${slot} anhören">Anhören</button><button type="button" class="text-button danger-text" data-sound-delete="${slot}" aria-label="Sound ${slot} löschen">Löschen</button>`:''}</div></div>`;
  }).join('')}</div><p class="muted">Beim Abendreset bleiben Sounds und Auswahl erhalten. Nur ein vollständiger Systemreset löscht die Bibliothek. Inaktive Sounds kannst du weiterhin anhören.</p></details>`;
}
function audioNormalizationControl(){
  return `<label class="sound-enabled-toggle"><input type="checkbox" data-audio-normalize ${questionAudio.normalized?'checked':''}>Lautstärke angleichen</label>`;
}
document.addEventListener('change',event=>{
  if(!event.target.matches('[data-audio-normalize]'))return;
  const a=questionAudio;a.normalized=event.target.checked;
  if(a.clipGain){
    const now=a.context.currentTime;
    a.clipGain.gain.cancelScheduledValues(now);
    a.clipGain.gain.setTargetAtTime(a.normalized?a.clipLevel:1,now,.015);
  }
  updateAudioControls();
});
function serverNow(){return serverClock.epoch+performance.now()-serverClock.mono;}
function updateAudioControls() {
  const a=questionAudio;
  document.querySelectorAll('[data-audio-normalize]').forEach(el=>{el.checked=a.normalized;});
  const active=a.sounds.filter(s=>s.enabled).length;
  soundPanel.querySelector('[data-audio-state]').textContent=!a.enabled?'Aus':a.muted||a.volume===0?'Stumm':a.context?.state==='running'?'Aktiv':'Bitte aktivieren';
  soundPanel.querySelector('[data-audio-enable]').textContent=a.enabled&&a.context?.state==='running'?'Sounds deaktivieren':'Sounds aktivieren';
  soundPanel.querySelector('[data-audio-mute]').disabled=!a.enabled;
  soundPanel.querySelector('[data-audio-mute]').textContent=a.muted?'Ton einschalten':'Stummschalten';
  soundPanel.querySelector('[data-audio-mute]').setAttribute('aria-pressed',String(a.muted));
  soundPanel.querySelector('[data-audio-test]').disabled=!a.enabled||a.muted||!active;
  soundPanel.querySelector('[data-audio-feedback]').textContent=a.error||(!a.sounds.length?'Noch keine Sounds hochgeladen.':!active?'Kein Sound für die Zufallsauswahl aktiv.':!a.enabled?'Einmal hier aktivieren, damit der Browser Sounds abspielen darf.':a.muted?'Stumm. Verpasste Sounds werden nicht nachgeholt.':`${active} von ${a.sounds.length} Sounds aktiv · neue Anfragen werden zufällig vertont.`);
}
function stopQuestionAudio() {
  const a=questionAudio;a.token++;a.queue=[];a.loading=false;
  if(a.source){a.source.onended=null;try{a.source.stop();}catch{}a.source.disconnect();a.source=null;}
  if(a.clipGain){a.clipGain.disconnect();a.clipGain=null;}a.clipLevel=1;
}
function syncQuestionAudio(next) {
  const a=questionAudio,available=!!next?.questionAudio;
  soundPanel.hidden=!(stageMode&&available);
  if(!available){stopQuestionAudio();a.enabled=false;a.owner=null;a.sequence=null;a.sounds=[];a.cache.clear();return;}
  const library=next.questionAudio,owner=next.me.id,generation=next.event.generation,runId=next.livePresentation?.runId||null;
  if(a.owner!==owner||a.generation!==generation){stopQuestionAudio();a.enabled=false;a.sequence=null;a.cache.clear();a.owner=owner;a.generation=generation;a.normalized=true;a.error='';}
  const activeKey=sounds=>sounds.filter(s=>s.enabled).map(s=>s.version).join(',');
  const combined=[...library.sounds,...(library.recordings||[])];
  if(stageMode&&a.enabled&&activeKey(a.sounds)!==activeKey(combined))stopQuestionAudio();
  a.sounds=combined;
  for(const key of a.cache.keys())if(!a.sounds.some(s=>s.version===key))a.cache.delete(key);
  if(a.runId!==runId||!next.event.questionsOpen){stopQuestionAudio();a.runId=runId;}
  const baseline=a.sequence===null;
  const fresh=library.events.filter(event=>!baseline&&event.sequence>a.sequence);
  a.sequence=library.sequence;
  if(stageMode&&a.enabled&&!a.muted&&a.volume>0&&!document.hidden&&next.event.questionsOpen&&runId){
    for(const event of fresh)if(event.runId===runId&&Math.abs(serverNow()-event.createdAtMs)<15000){
      const sound=randomQuestionSound();if(sound)a.queue.push({sound,event,generation,runId,preview:false});
    }
    void playNextQuestionSound();
  }
  updateAudioControls();
}
function randomQuestionSound() {
  const a=questionAudio,active=a.sounds.filter(s=>s.enabled),candidates=active.length>1?active.filter(s=>s.version!==a.lastVersion):active;
  const sound=candidates[Math.floor(Math.random()*candidates.length)];if(sound)a.lastVersion=sound.version;return sound;
}
async function unlockQuestionAudio() {
  const a=questionAudio;
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw Error('Dieser Browser unterstützt die Soundwiedergabe nicht.');
  if(!a.context){a.context=new Audio();a.gain=a.context.createGain();a.gain.connect(a.context.destination);a.context.onstatechange=updateAudioControls;}
  a.gain.gain.value=a.muted?0:a.volume;
  await a.context.resume();
  if(a.context.state!=='running')throw Error('Bitte die Soundwiedergabe im Browser erlauben und erneut aktivieren.');
  a.error='';
}
async function playNextQuestionSound() {
  const a=questionAudio;if(a.loading||a.source||!a.queue.length)return;
  const job=a.queue.shift(),token=a.token;
  const allowed=()=>token===a.token&&!document.hidden&&!a.muted&&a.volume>0&&a.sounds.some(s=>s.version===job.sound.version&&(job.preview||s.enabled))&&!!state?.questionAudio&&(job.preview||stageMode&&a.enabled&&a.runId===job.runId&&a.generation===job.generation);
  if(!allowed()){void playNextQuestionSound();return;}
  a.loading=true;let createdSource=null,createdGain=null;
  try{
    if(a.context?.state!=='running')throw Error('Der Browser hat den Ton pausiert. Bitte „Sounds aktivieren“ anklicken.');
    let decoded=a.cache.get(job.sound.version);
    if(!decoded){
      const response=await fetch(job.sound.id?`api.php?action=recording&id=${job.sound.id}&version=${job.sound.version}`:`api.php?action=sound&slot=${job.sound.slot}&version=${job.sound.version}`,{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error('Sound nicht verfügbar. Bitte die Ansicht aktualisieren.');
      const buffer=await a.context.decodeAudioData(await response.arrayBuffer());
      if(buffer.duration>(job.sound.id?30.01:15.2))throw Error('Dieser Sound ist zu lang.');
      decoded={buffer,level:playbackLevel(Array.from({length:buffer.numberOfChannels},(_,c)=>buffer.getChannelData(c)),buffer.sampleRate).gain};
      if(allowed()){if(a.cache.size>=10)a.cache.delete(a.cache.keys().next().value);a.cache.set(job.sound.version,decoded);}
    }
    if(!allowed())return;
    const source=createdSource=a.context.createBufferSource(),clipGain=createdGain=a.context.createGain();
    source.buffer=decoded.buffer;clipGain.gain.value=a.normalized?decoded.level:1;
    source.connect(clipGain);clipGain.connect(a.gain);a.source=source;a.clipGain=clipGain;a.clipLevel=decoded.level;
    source.onended=()=>{source.disconnect();clipGain.disconnect();if(a.source===source){a.source=null;a.clipGain=null;a.clipLevel=1;}void playNextQuestionSound();};
    source.start();a.error='';
   }catch(error){
    if(createdSource){createdSource.onended=null;try{createdSource.stop();}catch{}createdSource.disconnect();}
    if(createdGain)createdGain.disconnect();
    if(a.source===createdSource){a.source=null;a.clipGain=null;a.clipLevel=1;}
    if(token===a.token){a.error=error.message;toast(error.message,true);}
  }
  finally{if(token===a.token){a.loading=false;updateAudioControls();if(!a.source)void playNextQuestionSound();}}
}
async function previewQuestionSound(sound) {
  if(!sound)return;
  try{await unlockQuestionAudio();stopQuestionAudio();questionAudio.queue.push({sound,preview:true});void playNextQuestionSound();}catch(error){questionAudio.error=error.message;toast(error.message,true);updateAudioControls();}
}
soundPanel.addEventListener('click',async event=>{
  if(event.target.closest('[data-audio-normalize],label'))return;
  const a=questionAudio;
  if(event.target.closest('[data-audio-enable]')){
    if(a.enabled&&a.context?.state==='running'){a.enabled=false;stopQuestionAudio();}
    else try{await unlockQuestionAudio();a.enabled=true;a.muted=false;a.gain.gain.value=a.volume;a.sequence=state.questionAudio.sequence;}catch(error){a.error=error.message;}
  }else if(event.target.closest('[data-audio-mute]')){a.muted=!a.muted;a.gain.gain.value=a.muted?0:a.volume;stopQuestionAudio();}
  else if(event.target.closest('[data-audio-test]'))await previewQuestionSound(randomQuestionSound());
  updateAudioControls();
});
soundPanel.addEventListener('input',event=>{if(event.target.matches('[data-audio-volume]')){const a=questionAudio;a.volume=Number(event.target.value)/100;if(a.gain)a.gain.gain.value=a.muted?0:a.volume;if(a.volume===0)stopQuestionAudio();updateAudioControls();}});
document.addEventListener('visibilitychange',()=>{if(document.hidden){stopQuestionAudio();questionAudio.sequence=null;}});
root.addEventListener('click',async event=>{
  const el=event.target.closest('button');if(!el||busy||!state?.questionAudio)return;
  if(el.dataset.recordingPreview)await previewQuestionSound(state.questionAudio.recordings.find(s=>s.id===el.dataset.recordingPreview));
  if(el.dataset.recordingRemind){
    const person=state.recordingUsers.find(p=>p.id===el.dataset.recordingRemind);if(!person)return;
    const text=`Hey ${person.name}, deiner Aluhut-Akte fehlt noch die Stimme 🙂 Melde dich bitte auf ${location.origin} an und nimm deine kurze Zwischenfrage auf (maximal ${state.recordingPhrases?.maxSeconds||5} Sekunden). Danke!`;
    try{await navigator.clipboard.writeText(text);toast('Hinweis kopiert. Du kannst ihn jetzt persönlich verschicken.');}catch{showDialog(`<h2>Hinweis für ${e(person.name)}</h2><p>Zum Kopieren markieren:</p><textarea readonly rows="5">${e(text)}</textarea><button class="secondary" data-close>Schließen</button>`);}
  }
  if(el.dataset.recordingDelete){
    const sound=state.questionAudio.recordings.find(s=>s.id===el.dataset.recordingDelete);if(!sound)return;
    showDialog(`<h2>Aufnahme von ${e(sound.name)} löschen?</h2><p>${sound.archived?'Die archivierte Aufnahme wird entfernt.':'Die Person muss anschließend neu aufnehmen, bevor sie weiter mitspielen kann.'}</p><div class="dialog-actions"><button class="secondary" data-close>Abbrechen</button><button class="danger" id="delete-player-recording">Aufnahme löschen</button></div>`);
    modal.querySelector('#delete-player-recording').onclick=()=>mutate('recording-delete',{id:sound.id,version:sound.version},'Aufnahme gelöscht.');
  }
  if(el.dataset.soundUpload){soundPicker.dataset.slot=el.dataset.soundUpload;soundPicker.dataset.version=state.questionAudio.sounds.find(s=>s.slot===Number(el.dataset.soundUpload))?.version||'';soundPicker.value='';soundPicker.click();}
  if(el.dataset.soundPreview)await previewQuestionSound(state.questionAudio.sounds.find(s=>s.slot===Number(el.dataset.soundPreview)));
  if(el.dataset.soundDelete){
    const sound=state.questionAudio.sounds.find(s=>s.slot===Number(el.dataset.soundDelete));if(!sound)return;
    showDialog(`<h2>Sound ${sound.slot} löschen?</h2><p>${e(sound.name)} wird aus der Soundbibliothek entfernt.</p><div class="dialog-actions"><button type="button" class="secondary" data-close>Abbrechen</button><button type="button" class="danger" id="delete-question-sound">Löschen</button></div>`);
    modal.querySelector('#delete-question-sound').onclick=()=>mutate('sound-delete',{slot:String(sound.slot),version:sound.version},'Sound gelöscht.');
  }
});
soundPicker.addEventListener('change',async()=>{
  const file=soundPicker.files[0];if(!file||busy)return;
  const format=file.name.split('.').pop().toLowerCase();
  if(!['mp3','wav'].includes(format)||file.size<8||file.size>3145728){toast('Erlaubt sind MP3 und WAV mit höchstens 3 MB und 15 Sekunden.',true);return;}
  busy=true;mutationRevision++;soundPicker.disabled=true;document.body.classList.add('saving');toast('Sound wird geprüft und hochgeladen …');
  try{
    const response=await fetch('upload.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':state.csrf,'X-Upload-Kind':'question-sound','X-Event-Generation':String(state.event.generation),'X-Sound-Slot':soundPicker.dataset.slot,'X-Sound-Version':soundPicker.dataset.version,'X-Sound-Name':encodeURIComponent(file.name),'X-File-Type':format},body:file});
    let result;try{result=await response.json();}catch{throw Error('Der Upload ist fehlgeschlagen. Bitte versuche es erneut.');}
    if(!response.ok)throw Error(result.error||'Der Sound konnte nicht gespeichert werden.');
    state=result;lastSnapshot=JSON.stringify(state);render();toast('Sound gespeichert. Du kannst ihn jetzt anhören.');
  }catch(error){toast(error.message,true);}finally{busy=false;soundPicker.disabled=false;soundPicker.value='';document.body.classList.remove('saving');}
});
root.addEventListener('change',async event=>{
  if(event.target.matches('[data-recording-enabled]')){
    const s=state.questionAudio?.recordings.find(r=>r.id===event.target.dataset.recordingEnabled);if(!s)return;
    const enabled=event.target.checked;event.target.checked=s.enabled;
    await mutate('recording-enabled',{id:s.id,version:s.version,expectedEnabled:s.enabled,enabled},enabled?'Aufnahme aktiviert.':'Aufnahme deaktiviert.');return;
  }
  const el=event.target.closest('[data-sound-enabled]');if(!el)return;
  const sound=state.questionAudio?.sounds.find(s=>s.slot===Number(el.dataset.soundEnabled));if(!sound)return;
  const enabled=el.checked;el.checked=sound.enabled;
  if(busy)return;
  await mutate('sound-enabled',{slot:String(sound.slot),version:sound.version,enabled,expectedEnabled:sound.enabled},enabled?'Sound für die Zufallsauswahl aktiviert.':'Sound aus der Zufallsauswahl genommen.');
});

function closeVoiceEditor(){
  const recorder=voiceRecorder;voiceRecorder=null;void recorder?.dispose();
  voiceEditing=false;voiceSuccess=false;voiceOwner='';voiceChoice='';voiceVersion='';voiceStatusKey='';voicePhase='idle';voiceError='';voiceFile.value='';
  voiceScreen.hidden=true;root.hidden=false;
}
function syncVoiceScreen(next){
  const eligible=next.me&&!next.me.pizzaRequired&&!next.me.admin&&!next.questionAudio&&!next.me.passwordChangeRequired&&next.recordingPhrases?.enabled!==false;
  const owner=eligible?`${next.me.id}:${next.event.generation}`:'';
  const choice=next.recordingPhrases?.choice?.id||'',version=next.recording?.version||'';
  if(voiceOwner&&(voiceOwner!==owner||voiceChoice!==choice||voiceVersion!==version||voiceLimit!==(next.recordingPhrases?.maxSeconds||5))){const editing=voiceEditing;closeVoiceEditor();voiceEditing=editing&&owner===`${next.me?.id}:${next.event.generation}`;}
  voiceLimit=next.recordingPhrases?.maxSeconds||5;
  if(!eligible||(!next.me.recordingRequired&&!voiceEditing&&!voiceSuccess)){if(voiceRecorder||voiceOwner)closeVoiceEditor();voiceScreen.hidden=true;root.hidden=false;return false;}
  voiceOwner=owner;voiceChoice=choice;voiceVersion=version;
  if(!voiceRecorder){
    const recorder=new VoiceRecorder(event=>{
      if(voiceRecorder!==recorder)return;
      const changed=voicePhase!==event.phase||voiceError!==event.error;
      voicePhase=event.phase;voiceError=event.error;
      if(changed)paintVoiceScreen();
      voiceScreen.querySelector('[data-voice-seconds]')?.replaceChildren(document.createTextNode((event.phase==='recording'?Math.max(0,voiceLimit-event.elapsed):event.elapsed||voiceLimit).toFixed(1).replace('.',',')+' s'));
    },voiceLimit);voiceRecorder=recorder;
  }
  root.hidden=true;voiceScreen.hidden=false;
  // Keep the entire recorder and native picker stable during normal polling.
  const key=JSON.stringify([voiceOwner,choice,version,next.recordingPhrases?.items,voiceSuccess]);
  if(key!==voiceStatusKey){voiceStatusKey=key;paintVoiceScreen();}
  return true;
}
function paintVoiceScreen(){
  if(!state?.me||!voiceOwner)return;
  const choice=state.recordingPhrases?.choice,items=state.recordingPhrases?.items||[],phase=voicePhase;
  const working=voiceSaving||['permission','recording','processing'].includes(phase);
  const locked=!!state.recording&&!!choice;
  const actions=voiceSuccess?'<button class="primary full" data-voice="continue">Weiter zu meiner Akte</button>':!choice?`<button class="primary full" data-voice="choose" ${items.length?'':'disabled'}>Diesen Satz wählen</button>`:phase==='review'?'<button class="secondary full" data-voice="play">▷ Aufnahme anhören</button><button class="secondary full" data-voice="permission">Neu aufnehmen</button><button class="primary full" data-voice="save">Diese Aufnahme verwenden</button>':phase==='recording'?'<button class="primary full" data-voice="stop">■ Aufnahme beenden</button>':phase==='ready'?'<button class="primary full" data-voice="start">● Aufnahme starten</button>':`<button class="primary full" data-voice="permission" ${working?'disabled':''}>${phase==='permission'?'Mikrofonfreigabe abwarten …':phase==='processing'?'Aufnahme wird vorbereitet …':'Mikrofon freigeben'}</button>`;
  const hint=voiceSuccess?'Dein Sound ist jetzt im Zufallspool.':phase==='ready'?'Mikrofon bereit. Du startest die Aufnahme selbst.':phase==='recording'?`● Aufnahme läuft · Stopp nach maximal ${voiceLimit} Sekunden.`:phase==='review'?'Hör kurz rein. Erst mit deiner Bestätigung wird gespeichert.':'Mikrofon aus. Noch wird nichts aufgenommen.';
  voiceScreen.innerHTML=`<div class="voice-sheet"><header class="topbar">${brand()}<button class="icon-button" data-voice="logout" aria-label="Abmelden">${icon('exit')}</button></header><main class="voice-body"><div class="voice-progress" aria-label="${voiceSuccess?'3':choice?'2':'1'} von 3 Schritten abgeschlossen"><span class="done"></span><span class="${choice?'done':''}"></span><span class="${voiceSuccess?'done':''}"></span></div><p class="eyebrow">SONDERAUSGABE · DEINE STIMME</p><h1>${voiceSuccess?'Stimme archiviert.':'Jetzt hast du das Wort.'}</h1><p class="voice-lead">${voiceSuccess?`Willkommen im inneren Kreis, ${e(state.me.name)}.`:'Fast geschafft – nur noch deine Stimme. Sprich deinen Satz ein: kurz, deutlich, überzeugend.'}</p><div class="voice-edition"><span>UNABHÄNGIG. UNBELEGT.</span><span>MAX. ${voiceLimit} SEK.</span></div>${voiceSuccess?'':`<section class="voice-quote"><p>${choice?'DEIN RESERVIERTER SATZ':'WÄHLE DEINE WORTMELDUNG'}</p><blockquote>${choice?'„'+e(choice.text)+'“':items.length?'Jeder Satz gehört genau einer Stimme.':'Alle Sätze sind vergeben.'}</blockquote></section>${!locked?`<label class="voice-phrase-label">${choice?'Anderen freien Satz wählen':'Freier Satz'}<select id="voice-phrase" ${working?'disabled':''}>${choice?'<option value="">Deinen bisherigen Satz behalten</option>':''}${items.filter(p=>p.id!==choice?.id).map(p=>`<option value="${p.id}">${e(p.text)}</option>`).join('')}</select></label>${!items.length?'<p class="voice-empty">Bitte den Admin bitten, die Satzliste zu ergänzen. Diese Ansicht aktualisiert sich automatisch.</p>':''}`:'<p class="voice-assigned">Dieser Satz bleibt dir zugeordnet. Du kannst deine Aufnahme jederzeit ersetzen.</p>'}<div class="voice-meter" data-phase="${phase}"><div class="voice-wave" aria-hidden="true">${Array.from({length:17},(_,i)=>`<i class="wave-${i%5}"></i>`).join('')}</div><strong data-voice-seconds>${(voiceRecorder?.elapsed||voiceLimit).toFixed(1).replace('.',',')} s</strong></div>`}<p class="voice-status" role="status">${e(hint)}</p><p class="voice-error" role="alert" ${voiceError?'':'hidden'}>${e(voiceError)}</p><div class="voice-actions" ${voiceSaving?'inert':''}>${actions}</div>${!voiceSuccess&&choice?`<button class="text-button full" data-voice="file" ${working?'disabled':''}>Mikrofon geht nicht? Audiodatei auswählen</button>`:''}${!voiceSuccess&&voiceEditing&&state.recording?'<button class="text-button full" data-voice="cancel">Zurück zum Profil · alte Aufnahme behalten</button>':''}<p class="voice-privacy">${voiceSaving?'Aufnahme wird sicher gespeichert …':'Erst mit deiner Bestätigung wird der Sound gespeichert. Er kann bei Zwischenfragen zufällig auf der Bühne ertönen.'}</p></main></div>`;
}
async function selectVoicePhrase(id){
  if(busy||voiceSaving||!id)return;
  busy=true;mutationRevision++;
  try{
    const next=await api('recording-phrase',{phraseId:id,expectedId:state.recordingPhrases?.choice?.id||'',generation:state.event.generation});
    const editing=voiceEditing;closeVoiceEditor();voiceEditing=editing;state=next;lastSnapshot=JSON.stringify(state);render();
  }catch(error){
    try{state=await api();lastSnapshot=JSON.stringify(state);render();}catch{}
    voiceError=error.message;paintVoiceScreen();
  }finally{busy=false;}
}
async function saveVoiceRecording(){
  if(busy||voiceSaving||!voiceRecorder?.blob||!voiceChoice)return;
  voiceSaving=true;busy=true;mutationRevision++;paintVoiceScreen();
  const owner=voiceOwner;
  try{
    const response=await fetch('upload.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(state.event.generation),'X-Sound-Version':voiceVersion,'X-Phrase-Id':voiceChoice},body:voiceRecorder.blob});
    let result;try{result=await response.json();}catch{throw Error('Der Server antwortet gerade nicht. Deine Aufnahme bleibt hier zum erneuten Speichern bereit.');}
    if(!response.ok){
      if([401,403,409].includes(response.status)){try{state=await api();render();}catch{}}
      throw Error(result.error||'Die Aufnahme konnte nicht gespeichert werden.');
    }
    if(owner!==voiceOwner)return;
    state=result;lastSnapshot=JSON.stringify(state);voiceVersion=result.recording.version;voiceSuccess=true;voiceError='';voiceRecorder.stopPlayback();voiceRecorder.blob=null;paintVoiceScreen();
  }catch(error){voiceError=error.message;paintVoiceScreen();}
  finally{voiceSaving=false;busy=false;paintVoiceScreen();}
}
voiceScreen.addEventListener('change',event=>{if(event.target.id==='voice-phrase'&&state.recordingPhrases?.choice)void selectVoicePhrase(event.target.value);});
voiceScreen.addEventListener('click',async event=>{
  const action=event.target.closest('[data-voice]')?.dataset.voice;if(!action||busy||voiceSaving)return;
  if(action==='choose')await selectVoicePhrase(voiceScreen.querySelector('#voice-phrase')?.value);
  if(action==='permission')await voiceRecorder?.requestMicrophone();
  if(action==='start')voiceRecorder?.start();
  if(action==='stop')voiceRecorder?.stop();
  if(action==='play')await voiceRecorder?.play();
  if(action==='file'){voiceFile.value='';voiceFile.click();}
  if(action==='save')await saveVoiceRecording();
  if(action==='cancel'||action==='continue'){closeVoiceEditor();tab=action==='continue'&&state.election?.status==='voting'?'home':'profile';showWords=true;render();window.scrollTo({top:0});}
  if(action==='logout'){closeVoiceEditor();await mutate('logout',{},'Du bist abgemeldet.');}
});
voiceFile.addEventListener('change',async()=>{if(voiceFile.files[0]&&voiceRecorder&&!voiceSaving)await voiceRecorder.importFile(voiceFile.files[0]);voiceFile.value='';});
root.addEventListener('click',async event=>{
  if(busy||voiceSaving)return;
  if(event.target.closest('[data-own-recording-edit]')){voiceEditing=true;render();window.scrollTo({top:0});}
  if(event.target.closest('[data-own-recording-play]')&&state.recording){
    if(ownPlayback.audio)stopOwnRecording();else playOwnRecording();
  }
});
function ownRecordingKey(next){
  return next?.me&&!next.me.admin&&!next.me.passwordChangeRequired&&!next.me.recordingRequired&&next.recording
    ?JSON.stringify([next.me.id,next.event.generation,next.recording.id,next.recording.version]):null;
}
function syncOwnRecording(next){
  if(ownPlayback.key&&(ownPlayback.key!==ownRecordingKey(next)||tab!=='profile'||stageMode||voiceEditing||next.election?.status==='voting'))stopOwnRecording();
}
function stopOwnRecording(status=''){
  const audio=ownPlayback.audio;
  ownPlayback.audio=null;ownPlayback.key=null;ownPlayback.status=status;
  if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio.remove();}
  updateOwnRecordingControls();
}
function updateOwnRecordingControls(){
  const audio=ownPlayback.audio,button=root.querySelector('[data-own-recording-play]');
  if(button){button.textContent=audio?'Wiedergabe stoppen':'Aufnahme anhören';button.setAttribute('aria-pressed',String(!!audio));}
  const status=root.querySelector('[data-own-recording-status]');
  if(status&&status.textContent!==ownPlayback.status)status.textContent=ownPlayback.status;
  const progress=root.querySelector('[data-own-recording-progress]');
  if(progress){
    const seconds=value=>`${Math.floor(value/60)}:${String(Math.floor(value%60)).padStart(2,'0')}`;
    progress.textContent=audio?`${seconds(audio.currentTime||0)} / ${seconds(state.recording.durationMs/1000)}`:'';
  }
}
function playOwnRecording(){
  const key=ownRecordingKey(state);if(!key)return;
  stopOwnRecording();
  const own=state.recording,audio=document.createElement('audio');
  audio.hidden=true;audio.preload='none';audio.dataset.ownRecordingAudio='';
  ownPlayback.audio=audio;ownPlayback.key=key;ownPlayback.status='Aufnahme wird geladen …';
  // Same-origin, authenticated endpoint; no microphone permission or TV activation needed.
  audio.src=`api.php?action=recording&id=${encodeURIComponent(own.id)}&version=${encodeURIComponent(own.version)}`;
  document.body.append(audio);
  const current=()=>ownPlayback.audio===audio;
  const failed=message=>{if(current())stopOwnRecording(message);};
  audio.addEventListener('playing',()=>{if(current()){ownPlayback.status='Deine Aufnahme läuft.';updateOwnRecordingControls();}});
  audio.addEventListener('timeupdate',()=>{if(current())updateOwnRecordingControls();});
  audio.addEventListener('ended',()=>{if(current())stopOwnRecording('Aufnahme zu Ende. Du kannst sie erneut anhören.');});
  audio.addEventListener('error',()=>failed('Die Aufnahme konnte nicht geladen werden. Bitte erneut versuchen oder die Seite aktualisieren.'));
  updateOwnRecordingControls();
  // Call play directly in the click gesture so mobile browsers allow sound.
  audio.play().catch(error=>failed(error.name==='NotAllowedError'?'Bitte die Tonwiedergabe im Browser erlauben und erneut auf „Aufnahme anhören“ tippen.':'Die Aufnahme konnte nicht abgespielt werden. Bitte erneut versuchen.'));
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopOwnRecording();});
window.addEventListener('pagehide',()=>stopOwnRecording());
function ownRecordingCard(){if(!state.recording)return state.recordingPhrases?.enabled===false?'<section class="card"><h2>Deine Stimme</h2><p>Die Aufnahmefunktion ist derzeit vom Admin ausgeschaltet.</p></section>':'';return `<section class="card"><h2>Deine Stimme</h2><p>${state.recordingPhrases?.choice?e(state.recordingPhrases.choice.text):'Deine gespeicherte Zwischenfrage'}</p><p>${((state.recording?.durationMs||0)/1000).toLocaleString('de-DE',{maximumFractionDigits:2})} Sekunden · ${state.recording?.enabled?'Im Zufallspool aktiv':'Vom Admin deaktiviert'}</p><div class="sound-slot-actions"><button type="button" class="secondary" data-own-recording-play aria-pressed="false">Aufnahme anhören</button>${state.recordingPhrases?.enabled!==false?'<button class="secondary" data-own-recording-edit>Neu aufnehmen</button>':'<p>Neue Aufnahmen sind derzeit ausgeschaltet.</p>'}</div><p data-own-recording-status role="status"></p><p data-own-recording-progress aria-label="Wiedergabefortschritt"></p></section>`;}
function phraseInputRow(p={text:'',ownerName:null}){return `<div class="phrase-editor-row"><label>Aufnahmesatz<input name="phrase" value="${e(p.text)}" minlength="3" maxlength="200" required ${p.ownerName?'readonly':''}></label>${p.ownerName?`<p>Reserviert: <strong>${e(p.ownerName)}</strong></p>`:'<button type="button" class="text-button danger-text" data-phrase-remove>Satz entfernen</button>'}</div>`;}
function recordingPhraseAdmin(){
 const pool=state.recordingPhrases;if(!pool)return '';const used=pool.items.filter(p=>p.ownerId),free=pool.items.length-used.length;
 return `<section class="card phrase-library"><h2>Zwischenfragen · Aufnahmesätze</h2><p><strong>${free} frei · ${used.length} reserviert · ${pool.items.length} insgesamt</strong></p><p>Ein Satz pro Spieler. Reservierte Sätze bleiben unverändert. Ohne freie Sätze warten neue Gäste auf eine Ergänzung.</p><form id="recording-phrases-form" data-version="${pool.version}"><label class="sound-enabled-toggle"><input type="checkbox" name="enabled" ${pool.enabled?'checked':''}>Aufnahmefunktion aktiv</label><p>Aus: keine Aufnahme-Pflicht, keine Satzwahl und keine neuen Aufnahmen. Gespeicherte Sounds spielen weiter. Die Änderung gilt nach dem Speichern.</p><label>Maximale Aufnahmedauer in Sekunden<input type="number" name="maxSeconds" min="1" max="30" step="1" value="${pool.maxSeconds}" required></label><p>1–30 Sekunden. Gilt für neue Aufnahmen und Uploads; bereits gespeicherte Sounds bleiben erhalten. Für die längeren Beispielsätze kannst du mehr Zeit einstellen.</p><div data-phrase-rows>${pool.items.map(phraseInputRow).join('')}</div><button type="button" class="secondary full" data-phrase-add>+ Satz hinzufügen</button><p>1–200 Sätze, jeweils 3–200 Zeichen. Reservierte Sätze sind geschützt.</p><button class="primary full" type="submit">Sätze & Aufnahmedauer speichern</button></form></section>`;
}
root.addEventListener('submit',async event=>{if(event.target.id!=='recording-phrases-form')return;event.preventDefault();await mutate('recording-phrases',{version:event.target.dataset.version,maxSeconds:Number(event.target.elements.maxSeconds.value),enabled:event.target.elements.enabled.checked,terms:[...event.target.querySelectorAll('[name=phrase]')].map(el=>el.value.trim())},'Sätze und Aufnahmedauer gespeichert.');});
root.addEventListener('input',event=>{if(event.target.closest('#recording-phrases-form'))dirty=true;});
root.addEventListener('click',event=>{if(busy)return;if(event.target.closest('[data-phrase-add]')){const rows=root.querySelector('[data-phrase-rows]');if(rows.children.length>=200){toast('Maximal 200 Sätze.',true);return;}rows.insertAdjacentHTML('beforeend',phraseInputRow());dirty=true;rows.lastElementChild.querySelector('input').focus();}const remove=event.target.closest('[data-phrase-remove]');if(remove){remove.closest('.phrase-editor-row').remove();dirty=true;}});
