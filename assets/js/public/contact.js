/**
 * Public contact form. The message is stored through the contact service; the
 * confirmation is only shown once the database write has actually succeeded.
 */
import { initDb } from '../core/db.js';
import { sendContactMessage, CONTACT_TOPICS } from '../services/contact.js';
import { setButtonLoading } from '../core/ui.js';

const form = document.getElementById('contact-form');
const status = document.getElementById('contact-status');

function show(message, tone = 'error') {
  if (!status) return;
  status.innerHTML = `<div class="alert alert-${tone}" style="margin-top:.75rem">${message}</div>`;
}

async function boot() {
  await initDb();
  if (!form) return;
  const select = form.elements.topic;
  if (select) {
    select.innerHTML = CONTACT_TOPICS.map((topic) => `<option>${topic}</option>`).join('');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (status) status.innerHTML = '';
    const button = document.getElementById('contact-submit');
    const values = {
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim(),
      phone: form.elements.phone.value.trim(),
      topic: form.elements.topic.value,
      message: form.elements.message.value.trim()
    };
    if (!values.name || values.name.length < 2) { show('Enter your name so the library can reply.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { show('Enter a valid email address.'); return; }
    if (values.message.length < 20) { show('Please write at least 20 characters so the library can help.'); return; }

    setButtonLoading(button, true, 'Sending…');
    try {
      await sendContactMessage(values);
      form.reset();
      show('Message sent. The library will reply to your email address. Keep a copy of what you sent.', 'success');
      if (select) select.innerHTML = CONTACT_TOPICS.map((topic) => `<option>${topic}</option>`).join('');
    } catch (err) {
      show(err.message || 'The message could not be sent. Please try again or email the library directly.');
    }
    setButtonLoading(button, false);
  });
}

boot().catch((err) => {
  console.error('[tss] contact page failed', err);
  show('The contact form could not start. Email tsslibrarymanagement@gmail.com instead.');
});
