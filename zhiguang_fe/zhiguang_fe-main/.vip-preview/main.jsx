import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import VipPage from '../src/pages/VipPage.tsx';
function Preview() { return <><div style={{padding:'12px 20px',background:'#fff3cd',color:'#664d03',fontSize:14}}>本地界面预览：使用模拟账号和数据，不会发起真实支付。　<select defaultValue="PURCHASE_REQUIRED" onChange={e=>{window.previewStatus=e.target.value; window.dispatchEvent(new Event('focus'));}}><option value="PURCHASE_REQUIRED">待购买</option><option value="ALLOW">已开通</option><option value="DENY">暂不可用</option><option value="ERROR">查询失败</option></select></div><VipPage /></> }
createRoot(document.getElementById('root')).render(<BrowserRouter><Preview /></BrowserRouter>);
