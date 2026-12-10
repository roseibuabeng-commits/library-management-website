/**
 * Student portal entry point.
 */
import { startPortal } from './shell.js';
import { studentRoutes } from '../views/student/index.js';

startPortal('student', studentRoutes).catch((err) => {
  console.error('[tss] student portal failed to start', err);
  const main = document.getElementById('main-content') || document.body;
  main.innerHTML = `
    <div class="container" style="padding:3rem 1.5rem">
      <div class="card" style="max-width:560px;margin:0 auto">
        <div class="card-body">
          <h1 style="font-size:1.2rem;margin-bottom:.5rem">The student portal could not start</h1>
          <p class="small muted">${String(err && err.message ? err.message : err).replace(/</g, '&lt;')}</p>
          <p class="small">Check the browser console for details, then reload the page.</p>
          <a class="btn btn-primary" href="/student/login.html">Return to sign in</a>
        </div>
      </div>
    </div>`;
});
