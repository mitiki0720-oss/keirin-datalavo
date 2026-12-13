import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {initializePredictionBackend} from './lib/predictionUiQaSource'
import { installLegacyReviewSnapshotStorageGuard } from './lib/legacyReviewSnapshotStorage.ts'

installLegacyReviewSnapshotStorageGuard()

const render=()=>createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
function showBackendFault(){
  const app=document.getElementById('root')!;
  app.inert=true;
  if(document.getElementById('prediction-backend-fault'))return;
  const alert=document.createElement('div');alert.id='prediction-backend-fault';alert.setAttribute('role','alert');
  alert.style.cssText='position:fixed;inset:0;z-index:2147483647;background:white;color:#26354e;padding:24px;overflow:auto';
  alert.textContent='保存先の整合性を確認できません。保存・出力を停止しました。元原本を削除せず、別タブや古い版を閉じてください。自動的に旧保存先へ戻ることはありません。';
  document.body.appendChild(alert);
}
window.addEventListener('kurari:prediction-backend-fault',showBackendFault);
void initializePredictionBackend().then(render).catch(showBackendFault)
