import { installBridge } from './bridge.js';
import { validateTrackConfig } from './protocol.js';

async function bootstrap() {
  if (!document.getElementById('imgTbl') || window.loraxUcsc) return;
  // Mark before the asynchronous fetch so repeated script insertion cannot race.
  window.loraxUcsc = { loading: true };
  try {
    const response = await fetch('/lorax-dataset.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Dataset configuration returned HTTP ${response.status}`);
    window.loraxUcsc = installBridge(window, validateTrackConfig(await response.json()));
  } catch (error) {
    delete window.loraxUcsc;
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.textContent = `Lorax could not start: ${error.message}`;
    document.getElementById('imgTbl')?.before(alert);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
else bootstrap();
