import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {predictionIdbQa,refreshPredictionQa} from './lib/predictionUiQaSource'
import { installLegacyReviewSnapshotStorageGuard } from './lib/legacyReviewSnapshotStorage.ts'

installLegacyReviewSnapshotStorageGuard()

const render=()=>createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
if(predictionIdbQa){
  void refreshPredictionQa().then(render).catch(()=>{document.getElementById('root')!.textContent='IndexedDB試験接続失敗：保存・出力を停止しました';});
}else render()
