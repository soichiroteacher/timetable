'use strict';
// タブの切り替え・見本・起動(ほかの js をすべて読み込んだあとに動かす)

document.querySelectorAll('nav.tabs button[data-tab]').forEach(b=> b.addEventListener('click', ()=>{
  if(!state) return;
  view.tab = b.dataset.tab; savePref(); renderAll();
}));
document.addEventListener('keydown', e=>{
  if(e.key==='Escape'){ document.querySelectorAll('.overlay.show').forEach(o=>o.classList.remove('show')); if(guideIdx>=0) endGuide(); }
  if((e.ctrlKey||e.metaKey) && e.key==='s'){ e.preventDefault(); doSave(); }
});
function loadSample(){
  state = makeSample(); fileHandle = null; viewOnly = null; isSample = true; editing = false; dirty = false;
  resetUndo();
  if(!TABS[view.tab] || !document.querySelector('nav.tabs [data-tab="'+view.tab+'"]')) view.tab = 'base';
  renderAll();
  setStatus('見本を表示しています(「編集する」で入力も試せます。保存はされません)', 'saved');
}
$('bnSample').addEventListener('click', loadSample);
$('bnGuide').addEventListener('click', startGuide);
// 「❓ 使い方」: 画面ガイドと「見本で試す」を選ぶ(データのファイルが自動で開くようになって、はじめの画面の「見本で試す」が見えなくなったため、ここにも置く)
$('btnHelp').addEventListener('click', ()=>{ $('hpSampleItem').hidden = isSample; $('hpEndItem').hidden = !isSample; openOverlay('helpOverlay'); });
$('hpClose').addEventListener('click', ()=>closeOverlay('helpOverlay'));
$('hpGuide').addEventListener('click', ()=>{ closeOverlay('helpOverlay'); startGuide(); });
$('hpSample').addEventListener('click', async ()=>{
  // 編集中なら、先に保存して編集を終える(「編集中」の印を残したまま見本に移らないように)
  if(editing && !isSample){
    if(!confirm('編集を終えて(入力した内容は保存します)、見本を開きます。よろしいですか？')) return;
    await stopEditing();
    if(editing) return;   // 保存できなかった・やめたとき
  }
  closeOverlay('helpOverlay');
  loadSample();
});
// 見本を終わる: ページを開き直すと、いつもの(一番新しい年度の)ファイルが開く
ACTIONS.endSample = async ()=>{ if(!(await confirmDiscard())) return; editing = false; dirty = false; location.reload(); };

async function boot(){
  if(!TABS[view.tab] || !document.querySelector('nav.tabs [data-tab="'+view.tab+'"]')) view.tab = 'base';
  // 開発用: アドレスの最後が「#check」のときは、データのファイルを開かずに、見本で計算の自動チェックをする(tests/check.js。ZIP には入らない)
  if(location.hash==='#check'){
    loadSample();
    const loadJs = src => new Promise(res=>{ const el = document.createElement('script'); el.src = src+'?t='+Date.now(); el.onload = el.onerror = res; document.head.appendChild(el); });
    await loadJs('tests/expected.js'); await loadJs('tests/check.js');
    if(window.runTimetableCheck) await runTimetableCheck();
    else alert('tests/check.js が見つかりません(計算の自動チェックは、開発用のフォルダでだけ使えます)。');
    return;
  }
  renderAll();
  if(!supportsFSA){
    $('bnLast').hidden = false;
    $('bnLast').innerHTML = '<b style="color:var(--warn)">このブラウザでは、データファイルへの保存ができません。Chrome か Edge で開いてください。</b>';
    return;
  }
  // 覚えているデータのフォルダから、一番新しい年度のファイルを開く(js/folder.js)。
  // ブラウザの決まりで、許可が切れているときは、ボタンを押してもらってから開く
  // 許可がなければ、フォルダを選ばずに <script src> で一番新しい年度を見るだけで開く(見るだけの先生はこれで足りる)
  let d; try{ d = await idbGet('dataDir'); }catch(e){}
  if(d){ dataDir = d; if(await dirPermission(d, false)){ await openFromDir(); return; } }
  if(await openByScript()) return;
  if(!d){
    // 以前の版(ファイルを直接開いていた版)を使っていた人への案内
    let old; try{ old = await idbGet('lastFile'); }catch(e){}
    if(old) showBanner('使い方が変わりました。これからは、データファイルが入っている<b>フォルダ</b>(このアプリと同じフォルダ)を選んで使います。「データのフォルダを選ぶ」で選んでください。');
    return;
  }
  showBanner('データのフォルダ「'+esc(d.name)+'」を開くには、ここを押してください → <button class="primary" id="bnDirBtn">データのフォルダを開く</button>');
  $('bnDirBtn').addEventListener('click', async ()=>{
    if(!(await dirPermission(d, true))){ alert('フォルダを開く許可がありませんでした。もう一度押すか、「データのフォルダを選ぶ」で選び直してください。'); return; }
    await openFromDir();
  });
}
boot();
