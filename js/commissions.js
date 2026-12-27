/* Commissions form: sends the enquiry to Web3Forms, which emails it to the inbox the access key
   was created for. Without JS the form still posts there directly (Web3Forms shows its own
   confirmation page). */
(() => {
  const form = document.querySelector('.cm-form');
  if (!form) return;
  const button = form.querySelector('.cm-submit');
  const label = button.querySelector('span');
  const error = form.querySelector('.cm-error');
  const thanks = form.querySelector('.cm-thanks');

  // Only send what applies: business fields if they said yes, address if they chose delivery,
  // and the ticked piece types as one readable line.
  function payload() {
    const data = new FormData(form);
    const out = {};
    for (const [k, v] of data) if (k !== 'kind') out[k] = typeof v === 'string' ? v.trim() : v;
    out.kind = data.getAll('kind').join(', ') || 'Not specified';
    if (out.business !== 'yes') { delete out.company; delete out.site; }
    if (out.handover !== 'delivery') { delete out.address; delete out.town; delete out.postcode; }
    for (const k of Object.keys(out)) if (out[k] === '') delete out[k];
    return out;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.hidden = true;
    if (!form.reportValidity()) return; // name, a valid email and a message are required

    button.disabled = true;
    label.textContent = 'Sending…';
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload()),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || res.status);
      form.classList.add('sent');
      thanks.hidden = false;
      form.reset();
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      console.warn('Enquiry failed to send:', err);
      error.hidden = false;
    } finally {
      button.disabled = false;
      label.textContent = 'Send enquiry';
    }
  });
})();
