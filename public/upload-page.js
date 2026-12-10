'use strict';
const uploadForm = document.querySelector('#native-upload-form');
const deckInput = document.querySelector('#native-deck');
const submitButton = uploadForm.querySelector('button');
const feedback = document.querySelector('#upload-feedback');
let uploading = false;
function selectionError(file) {
  if (!file) return 'Bitte wähle zuerst deine Datei aus.';
  if (file.name.split('.').pop().toLowerCase()!=='pdf') return 'Erlaubt sind nur PDF-Dateien. PowerPoint-Dateien werden nicht unterstützt.';
  if (file.size < 5 || file.size > 41943040) return 'Die Datei darf höchstens 40 MiB groß sein.';
  return null;
}
deckInput.addEventListener('change', () => {
  if (uploading) return;
  const file = deckInput.files[0];
  const error = selectionError(file);
  submitButton.disabled = Boolean(error);
  submitButton.hidden = true;
  feedback.className = error && file ? 'error' : '';
  feedback.textContent = file ? (error || 'Ausgewählt: ' + file.name) : 'Noch keine Datei ausgewählt.';
  if (!error) uploadForm.requestSubmit();
});
uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  await uploadSelectedFile();
});
async function uploadSelectedFile() {
  if (uploading) return;
  const file = deckInput.files[0];
  const error = selectionError(file);
  if (error) { feedback.textContent = error; feedback.className = 'error'; return; }
  const format=file.name.split('.').pop().toLowerCase();
  uploading = true;
  submitButton.disabled = true;
  submitButton.hidden = true;
  deckInput.disabled = true;
  feedback.className = '';
  feedback.textContent = 'Datei wird hochgeladen …';
  try {
    const response = await fetch('/upload.php', {
      method:'POST', credentials:'same-origin',
      headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':uploadForm.elements.csrf.value,'X-File-Type':format},
      body:file,
    });
    let result;
    try { result = await response.json(); } catch { throw new Error('Der Server hat den Upload nicht angenommen. Bitte lade die Seite neu und versuche es erneut.'); }
    if (!response.ok) throw new Error(result.error || 'Der Upload ist fehlgeschlagen.');
    deckInput.value = '';
    feedback.textContent = 'PDF gespeichert. Die Folien werden jetzt aufbereitet. Den Fortschritt findest du in deinem Profil.';
  } catch (error) {
    feedback.textContent = error.message;
    feedback.className = 'error';
    deckInput.disabled = false;
    submitButton.disabled = false;
    submitButton.hidden = false;
  } finally { uploading = false; }
}
