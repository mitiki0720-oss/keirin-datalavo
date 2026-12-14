import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {initializePredictionBackend,predictionReleaseRehearsal,predictionActivationEnabled,recoverInterruptedPredictionActivation} from './lib/predictionUiQaSource'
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
  // Only available during the loopback release rehearsal; never a public
  // reset or fallback. Recovery independently checks all source bytes.
  if(predictionActivationEnabled&&window.localStorage.getItem("kurari-data-labo-prediction-backend-v1")!==null){
    const button=document.createElement('button');button.type='button';button.textContent=(predictionReleaseRehearsal?'試験専用：':'')+'中断した切替を再確認して再開';
    button.style.cssText='display:block;margin-top:16px';
    const result=document.createElement('p');result.setAttribute('role','status');
    button.onclick=()=>{
      if(!window.confirm((predictionReleaseRehearsal?'試験専用：':'')+'原本が完全一致し、切替記録だけが未完了の場合に限り再開します。元原本は削除しません。'))return;
      button.disabled=true;
      void recoverInterruptedPredictionActivation(true).then(()=>window.location.reload()).catch(e=>{result.textContent='再開不可・保存停止継続: '+(e instanceof Error?e.message:'UNKNOWN');button.disabled=false;});
    };
    alert.append(button,result);
  }
  document.body.appendChild(alert);
}
window.addEventListener('kurari:prediction-backend-fault',showBackendFault);
void initializePredictionBackend().then(render).catch(showBackendFault)
