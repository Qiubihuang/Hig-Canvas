import {installDownloads} from './components/StudioExtras';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const root = document.getElementById('root')!;
const probe = document.createElement('div');
probe.className = 'flex absolute invisible';
document.body.appendChild(probe);
const stylesReady = getComputedStyle(probe).display === 'flex' && getComputedStyle(probe).position === 'absolute';
probe.remove();
if (!stylesReady) {
  root.style.cssText = 'padding:48px;background:#141414;color:#eee;font:16px/1.8 sans-serif';
  root.textContent = '工作台样式加载不完整。请按 Ctrl + F5 刷新。如仍异常，请关闭旧版后台并重新解压完整安装包，保留原有数据目录。';
  throw new Error('Studio CSS not loaded');
}
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

installDownloads();

// Register only on the installed canvas, never on Vite or hosted previews.
if(location.origin==='http://127.0.0.1:3196' && 'serviceWorker' in navigator){
  navigator.serviceWorker.register('/hig-launch.js').catch(()=>console.warn('书签启动页无法注册，请使用启动画布.cmd'))
}
