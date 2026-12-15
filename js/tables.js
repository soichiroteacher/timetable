'use strict';
//////////////////////// 表を選んで Excel に書き出す(A4 たて・1枚のシート) ////////////////////////
// 画面の表(<table>)をそのまま読んで、上から順に1枚のシートに並べる。画面の表の作りを変えれば、Excel も同じになる。
// 考え方は行事予定アプリの教育課程編成タブの Excel 書き出しと同じ。列の幅は全部の表で共通なので、1列目だけ広くしてある。

// 選べる表の一覧。html() は <table> の文字を返す。off は選べない理由(あれば)
function exportableTables(){
  const tt = buildTimetable(), noEvents = state.events ? '' : '行事予定を読み込むと選べます';
  const mode = ['forecast','actual','plan'].includes(view.hoursMode) ? view.hoursMode : 'forecast';
  const modeLabel = { forecast:'予測と必要時数', actual:'実績', plan:'これからの予定' }[mode];
  let tally = null;   // 1年分を数えるのに少しかかるので、学年の数だけ数え直さない
  const hours = g => hoursTableHtml(tally || (tally = tallyHours(view.hoursDate)), mode, g);
  return state.meta.grades.map(g=>({ key:'hours'+g.grade, title:'時数 '+g.grade+'年('+modeLabel+')', off:noEvents, html:()=>hours(g.grade) }))
    .concat([
      { key:'counts', title:'1週間のコマ数(教科ごと)', off:tt.classes.length ? '' : '学級がありません', html:()=>weeklyCountsTableHtml(tt, tt.classes) },
      { key:'loads', title:'先生ごとの1週間の授業数', off:state.teachers.length ? '' : '先生がまだいません', html:()=>teacherLoadsTableHtml() },
    ]);
}
// 画面の表 → シートの行({ v, s } の並び)。startRow は、この表の最初の行の番号(1から)。結合するマスは merges に足す
// 見た目(s)の番号は js/xlsx.js の「スタイル」の説明のとおり
function tableToRows(table, startRow, merges){
  const rows = [], taken = {};   // taken: rowspan・colspan でふさがったマス
  [...table.rows].forEach((tr, r)=>{
    const row = rows[r] = rows[r] || [];
    let c = 0;
    [...tr.cells].forEach(td=>{
      while(taken[r+','+c]) c++;
      const text = td.textContent.trim(), total = tr.classList.contains('h-total');
      let v = text, s;
      if(td.closest('thead')) s = 1;
      else if(td.classList.contains('h-diff')){ v = Number(text.replace('−','-').replace('＋','').replace('±','')); s = td.classList.contains('h-short') ? 9 : total ? 10 : 8; }
      else { if(/^\d+(\.\d+)?$/.test(text)) v = Number(text); s = td.tagName==='TH' ? (total ? 5 : 4) : (total ? 7 : 6); }
      for(let y=0; y<td.rowSpan; y++) for(let x=0; x<td.colSpan; x++){
        taken[(r+y)+','+(c+x)] = true;
        (rows[r+y] = rows[r+y] || [])[c+x] = { v: y||x ? '' : v, s };   // 結合したマスにも罫線が付くように、全部に見た目を付ける
      }
      if(td.rowSpan>1 || td.colSpan>1) merges.push(xlsxCol(c+1)+(startRow+r)+':'+xlsxCol(c+td.colSpan)+(startRow+r+td.rowSpan-1));
      c += td.colSpan;
    });
  });
  return rows;
}
function buildTablesSheet(keys){
  if(state.events && !view.hoursDate) view.hoursDate = defaultHoursDate();
  const rows = [], merges = [], blank = { v:'', s:0 };
  const picked = exportableTables().filter(t=>!t.off && keys.includes(t.key));
  picked.forEach((t, i)=>{
    if(i) rows.push([blank]);
    rows.push([{ v:t.title, s:3 }]);
    const box = document.createElement('div'); box.innerHTML = t.html();
    tableToRows(box.querySelector('table'), rows.length+1, merges).forEach(r=>rows.push(r));
  });
  const width = Math.max(...rows.map(r=>r.length));
  const title = state.meta.fiscalYear+'年度 '+(state.meta.schoolName || '')+(isSample ? '(見本)' : '')
    + (picked.some(t=>t.key.startsWith('hours')) ? '　'+(view.hoursDate > fiscalStart(state.events.fiscalYear) ? mdLabel(addDays(view.hoursDate,-1))+'までが実績' : 'すべて予定') : '');
  return { name:'時数とコマ数', rows, merges, colWidths:[17, ...Array(width-1).fill(6.5)], portrait:true, fitWidth:true, title };
}

// 前に外した表を覚えておく(view.tablePickOff。ブラウザに保存)。はじめは全部
ACTIONS.openTablesXlsx = ()=>{
  const off = view.tablePickOff || [];   // 外した表だけを覚える(学年が増えたときに、新しい学年の表が抜けないように)
  $('tbList').innerHTML = exportableTables().map(t=>'<label'+(t.off ? ' class="off"' : '')+'><input type="checkbox" value="'+t.key+'"'+(t.off ? ' disabled' : off.includes(t.key) ? '' : ' checked')+'> '+esc(t.title)+(t.off ? '('+esc(t.off)+')' : '')+'</label>').join('');
  $('tbNote').textContent = state.events ? '時数の表は、「時数」の画面で選んでいる表示(予測・実績・これからの予定)と基準日で書き出します。' : '';
  $('tbErr').textContent = '';
  openOverlay('tablesOverlay');
};
const tableChecks = ()=>[...document.querySelectorAll('#tbList input:not(:disabled)')];
$('tbAll').addEventListener('click', ()=>tableChecks().forEach(x=>{ x.checked = true; }));
$('tbNone').addEventListener('click', ()=>tableChecks().forEach(x=>{ x.checked = false; }));
$('tbCancel').addEventListener('click', ()=>closeOverlay('tablesOverlay'));
$('tbOk').addEventListener('click', ()=>{
  const keys = tableChecks().filter(x=>x.checked).map(x=>x.value);
  if(!keys.length){ $('tbErr').textContent = '書き出す表に、1つ以上チェックを入れてください。'; return; }
  const usable = tableChecks().map(x=>x.value);
  view.tablePickOff = (view.tablePickOff || []).filter(k=>!usable.includes(k)).concat(usable.filter(k=>!keys.includes(k))); savePref();
  downloadXlsx('時数とコマ数_'+state.meta.fiscalYear+'年度'+(isSample ? '_見本' : '')+'_'+todayYmd()+'.xlsx', [buildTablesSheet(keys)]);
  closeOverlay('tablesOverlay');
});
