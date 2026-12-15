'use strict';
// 画面ガイド(はじめての人向けの使い方の案内)。画面の部品を1つずつ枠で囲んで説明する。
// 画面のボタンの名前や位置を変えたら、ここの説明も同時に直すこと(共通ルール)。

const GUIDE_STEPS = [
  { sel:'header.top', title:'上の帯',
    text:'今開いているデータの年度と学校名が出ます。見本を開いているときは「見本・保存されません」と出ます。右側に「編集する」「保存」「ファイルを開く(見るだけ)」「新規作成」「編集の記録」のボタンがあります。ふだんは、データのフォルダの一番新しい年度のファイルが自動で開きます。バックアップや古い年度のファイルを見たいときは「ファイルを開く(見るだけ)」を使います(見るだけで、直せません)。' },
  { sel:'nav.tabs', title:'画面の切り替え',
    text:'「基本時間割」「時間割を組む」「週時間割」「時数」「設定」の5つの画面があります。ここを押して切り替えます。' },
  { tab:'base', mode:'teacher', sel:'#baseSeg', title:'「教員」と「生徒」の切り替え',
    text:'基本時間割の画面では、ここで「教員」(先生ごとの時間割。ここに入力します)と「生徒」(学級ごとの時間割。自動でできます)を切り替えます。'},
  { tab:'base', mode:'teacher', sel:'#tGrid', title:'基本時間割の「教員」(ここに入力します)',
    text:'縦が先生、横が曜日と時限です。マスには、その時間に授業をする学級を「1-2」(1年2組)のように入れます。担任の先生の行に「道徳」「学活」「総合」と書くと、その先生の学級の授業になります。' },
  { sel:'#btnEdit', title:'直すときは「編集する」',
    text:'はじめは見るだけの状態です。直すときはここを押して、名前を入れてから始めます。名前は「○○先生が編集中」の表示と編集の記録に使います(次からは最初から入っています)。終わったら同じボタン(「編集を終える」になります)を押すと保存されます。見本でも入力を試せます(見本は保存されません)。' },
  { sel:'#btnLog', title:'編集の記録',
    text:'誰が・いつ編集したかの一覧を見られます(新しい順。何を変えたかは記録しません)。見本には、架空の記録が入っています。' },
  { tab:'base', mode:'teacher', sel:'#tIssues', title:'確認が必要なところ',
    text:'同じ学級の同じ時間に違う教科が重なっていたり、授業の入っていないコマがあったりすると、ここに出ます。表の中の、関係するマスにも色が付きます。' },
  { tab:'base', mode:'teacher', sel:'[data-act="importXlsx"]', title:'Excel から読み込む',
    text:'今お使いの時間割の Excel(A列に「担当」の見出しがある形)から、先生と時間割をまとめて取り込めます。試すときは、となりの「Excel に書き出す」で見本の Excel を作り、それを読み込んでみてください。' },
  { tab:'base', mode:'class', sel:'#cGrid', title:'基本時間割の「生徒」(自動でできます)',
    text:'「教員」の表から、学級ごとの時間割が自動でできます。マスにマウスを乗せると、授業をする先生の名前が出ます。直すときは「基本時間割」の「教員」で直します。' },
  { tab:'base', mode:'class', sel:'#cCounts', title:'1週間のコマ数',
    text:'学級ごとに、教科ごとの1週間のコマ数を数えています。合計が1週間の時限の数より少ないときは、授業の入っていないコマがあります。' },
  { tab:'build', step:'lessons', sel:'#bStepSeg', title:'時間割を組む',
    text:'担当表と条件から、基本時間割の案を自動で作ります。①担当表 → ②入れない時間 → ③教室と決まり → ④組む、の順に進みます。ボタンを押して手順を切り替えます(直すときは「編集する」を押してから。見本でも試せます)。'},
  { tab:'build', step:'lessons', sel:'[data-act="buildFromBase"]', title:'① 担当表を作る',
    text:'「今の基本時間割から担当表を作る」で、今の基本時間割の授業から、どの先生がどの学級に何を週何時間するかの表を作ります。表の中で、時数・2時間続き・教室・学年でそろえる(道徳・学活・総合など)を直せます。'},
  { tab:'build', step:'solve', sel:'[data-act="buildRun"]', title:'④ 自動で組む',
    text:'「▶ 自動で組む」で、先生・学級・特別教室が重ならない案を作ります(最大20秒ほど。押すたびに違う案)。案のマスをクリックするとそのコマを固定し、もう一度組むと残りだけを組み直します。よければ「この案を基本時間割にする」を押します(先に今のファイルをバックアップに控えます)。'},
  { tab:'week', sel:'[data-act="importEvents"]', title:'週時間割: 行事予定を読み込む',
    text:'「📥 行事予定を読み込む」で、行事予定アプリのフォルダから同じ年度の「行事予定_〇年度.js」を読み込むと(フォルダを選ぶ必要はありません。読めないときはファイルを選びます)、その①〜⑥に合わせて週ごとの時間割ができます(行事予定のファイルは書き換えません)。見本では、見本の行事予定を読み込んだ状態になっています。'},
  { tab:'week', sel:'#wNav', title:'週を選ぶ',
    text:'「前の週」「次の週」や日付で、見る週を選びます。下の「教員」「生徒」で表を切り替えられます。'},
  { tab:'week', sel:'[data-act="printWeek"]', title:'週時間割を印刷する・Excel に書き出す',
    text:'「🖨 印刷する」で、今出している表(教員・生徒、学年の絞り込みもそのまま)を A4 横で印刷します。「📤 Excel に書き出す」で、この週の時間割を「生徒」(全学級)と「教員」の2つのシートにして書き出します。どちらも編集しなくても使えます。'},
  { tab:'week', sel:'#wGrid', title:'週時間割',
    text:'青いマスは、行事のために時間を入れ替えた授業です(マウスを乗せると、基本の何時間目の授業かが出ます)。緑は行事、灰色は休みです。同じ先生が同じ時間に2か所の授業に入ってしまうときは、オレンジ色になり、上に出ます。'},
  { tab:'week', sel:'#wHowto', title:'この週だけ時間割を変える',
    text:'出張などで授業を入れ替えるときは、「編集する」を押してから、「生徒」の表のマスに教科(「数」「英」など)を入れます。先生は基本の時間割から自動で決まります。変えたマスは太い枠になり、表の下に一覧が出ます。Delete で元に戻ります。'},
  { tab:'week', sel:'[data-act="proposeFlex"]', title:'変動枠の案を作る',
    text:'「設定」で変動枠(学年一斉で週ごとに教科を入れ替えるコマ)を決めておくと、ここで、この週から年度末までの中身を、時数の足りない教科から自動で決められます(先生が重ならないように組みます)。見本では1年の火曜6時間目が変動枠です。案はマスに教科を入れて直せます。'},
  { tab:'hours', sel:'#hTable', title:'時数(実績と予測)',
    text:'週時間割から、学級ごと・教科ごとの時数を数えます。基準日より前が「実績」、あとが「予定」で、必要時数と比べた「過不足」を、足りないときは −12(赤)、多いときは ＋5(青)、ちょうどなら ±0 で出します。下に合計と、足りない教科の数があります。合計は行事予定アプリと同じ数え方で、「授業枠以外の時数」(夏休みの活動など)も入ります。基準日や表示(実績だけ・これからの予定だけ)は上で切り替えます。'},
  { tab:'hours', sel:'#tab-hours [data-act="openTablesXlsx"]', title:'表を選んで Excel に書き出す',
    text:'時数の表・1週間のコマ数・先生ごとの授業数から、いるものにチェックを入れて、A4 たての1枚のシートに並べて書き出せます。足りないところは、白黒で印刷しても分かるように、濃い灰色と太字になります。'},
  { tab:'settings', sel:'#tab-settings', title:'設定',
    text:'学級数、曜日ごとの時限の数、教科を決めます。下の「データのフォルダとバックアップ」に、自動で取ったバックアップの件数が出ます(編集を始めるとき、その日の分がなければ「バックアップ」フォルダに1つ控えます)。' },
  { sel:'#btnHelp', title:'案内はいつでも見られます',
    text:'ここを押すと、この案内をいつでも見られます。「見本で試す」も、ここから選べます(いつものデータは変わりません)。自分の学校のデータを作るときは、「データのフォルダを選ぶ」でフォルダを選んでから、「新規作成」で始めてください。' },
];
let guideIdx = -1;
function startGuide(){
  if(!state){ loadSample(); }
  view.weekMode = 'class';   // 週時間割の案内は、「生徒」の表で説明するため
  guideIdx = 0; showGuideStep();
}
function endGuide(){ guideIdx = -1; $('guide').hidden = true; }
function showGuideStep(){
  const st = GUIDE_STEPS[guideIdx];
  if(!st){ endGuide(); return; }
  if(st.tab && (view.tab!==st.tab || (st.mode && view.baseMode!==st.mode) || (st.step && view.buildStep!==st.step))){ view.tab = st.tab; if(st.mode) view.baseMode = st.mode; if(st.step) view.buildStep = st.step; savePref(); renderAll(); }
  const el = document.querySelector(st.sel);
  $('guide').hidden = false;
  $('gTitle').textContent = (guideIdx+1)+' / '+GUIDE_STEPS.length+'　'+st.title;
  $('gText').textContent = st.text;
  $('gPrev').disabled = guideIdx===0;
  $('gNext').textContent = guideIdx===GUIDE_STEPS.length-1 ? '終わる' : '次へ';
  const box = $('gBox'), bub = $('gBubble'), dim = $('gDim');
  if(!el){ box.hidden = true; dim.style.clipPath = ''; bub.style.left = '50%'; bub.style.top = '120px'; bub.style.transform = 'translateX(-50%)'; return; }
  // 表などの大きな部品は、上の端が見えるように置く(真ん中に合わせると、見出しが画面の外に出てしまうため)
  el.scrollIntoView({ block: el.offsetHeight > window.innerHeight*0.5 ? 'start' : 'center', inline:'nearest' });
  requestAnimationFrame(()=>{
    const r = el.getBoundingClientRect();
    // 大きすぎる部品(表など)は、見えている範囲だけを囲む
    const top = Math.max(r.top, 4), bottom = Math.min(r.bottom, window.innerHeight-4);
    const left = Math.max(r.left, 4), right = Math.min(r.right, window.innerWidth-4);
    const x1 = left-6, y1 = top-6, x2 = right+6, y2 = bottom+6;
    box.hidden = false;
    Object.assign(box.style, { left:x1+'px', top:y1+'px', width:(x2-x1)+'px', height:(y2-y1)+'px' });
    // 囲んだところだけ暗くしない(暗い幕に穴をあける)
    dim.style.clipPath = 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, '+x1+'px '+y1+'px, '+x2+'px '+y1+'px, '+x2+'px '+y2+'px, '+x1+'px '+y2+'px, '+x1+'px '+y1+'px)';
    bub.style.transform = '';
    const bw = Math.min(460, window.innerWidth-20);
    bub.style.width = bw+'px';
    const bh = bub.offsetHeight || 170;
    if(y2 + 10 + bh < window.innerHeight){ bub.style.top = (y2+10)+'px'; bub.style.left = Math.max(10, Math.min(left, window.innerWidth-bw-10))+'px'; }
    else if(y1 - 10 - bh > 0){ bub.style.top = (y1-10-bh)+'px'; bub.style.left = Math.max(10, Math.min(left, window.innerWidth-bw-10))+'px'; }
    else { bub.style.top = (window.innerHeight-bh-16)+'px'; bub.style.left = (window.innerWidth-bw-24)+'px'; } // 上にも下にも入らないときは、右下の角に
  });
}
$('gNext').addEventListener('click', ()=>{ guideIdx++; showGuideStep(); });
$('gPrev').addEventListener('click', ()=>{ if(guideIdx>0){ guideIdx--; showGuideStep(); } });
$('gClose').addEventListener('click', endGuide);
window.addEventListener('resize', ()=>{ if(guideIdx>=0) showGuideStep(); });
