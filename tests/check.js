// 計算の自動チェック(開発用。先生方には配らない。.gitattributes で ZIP から外している)
//
// 使い方: index.html を開くときに、アドレスの最後に「#check」を付ける(例: index.html#check)。
//   見本データの状態になり(データのファイルには一切触らない)、画面の右下に結果が出る。
//   ・「手で答えを決めた例」: 小さなデータを作り、答えを手で決めておいたもの。決まりが変わらない限り、ずっと合うはず。
//   ・「見本データの記録」: 見本(2026年度に固定)で出した数を tests/expected.js に記録しておき、同じになるかを比べる。
//     わざと計算を変えたときは、結果を確かめてから「今の結果を正しい答えとして保存」を押し、
//     書き出された expected.js で tests/expected.js を置き換える。
//   ・「時間割を組む」: 押すたびに違う案になるので、答えとは比べず、守るべき決まりを守っているかを調べる。
//
// アプリの中の関数や変数(state、buildWeek、tallyHours など)を、そのまま使っている。名前を変えたら、ここも合わせて直すこと。
// もとにしたもの: ../school-events/tests/check.js
(function(){
  'use strict';
  const FY = 2026, BASE_DATE = '2026-10-01';   // 見本の年度と、時数の基準日。年度が変わっても答えが変わらないように固定する
  const HAND = '手で答えを決めた例', SNAP = '見本データの記録', BUILD = '時間割を組む';
  const results = [];   // { group, name, ok, detail }
  function check(group, name, actual, expected){
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    results.push({ group, name, ok:a===e, detail:a===e ? '' : '答え: '+e+' / 計算: '+a });
  }
  // 小さなデータに入れ替えて試す(終わったら必ず元に戻す)
  function withState(s, fn){
    const saved = state;
    try{ state = normalizeState(s); subjectTeacherCache = null; return fn(); }
    finally{ state = saved; subjectTeacherCache = null; }
  }
  // 1年1組・1年2組だけの学校。先生は、国語(1-1担)・数学(1-2担)・技術・家庭
  function small(edit){
    const s = emptyState(FY);
    s.meta.grades = [ { grade:1, classes:2 } ];
    s.teachers = [
      { id:'a', role:'1-1担', subject:'国語', name:'甲' }, { id:'b', role:'1-2担', subject:'数学', name:'乙' },
      { id:'c', role:'', subject:'技術', name:'丙' }, { id:'d', role:'', subject:'家庭', name:'丁' },
    ];
    s.base = { a:{}, b:{}, c:{}, d:{} };
    edit && edit(s);
    return s;
  }
  const MON = '2026-04-13';   // 月曜
  function eventsOf(days, more){
    return convertEventsFile(Object.assign({ meta:{ schoolName:'例', fiscalYear:FY }, classCounts:{ g1:2 }, days }, more || {}), '例.js', [1]);
  }
  const cellsOf = (w, cid, key)=> w.byClass[cid][key].map(c=>[c.text, c.kind]);

  //////////////////// 1. 手で答えを決めた例 ////////////////////
  function handCases(){
    withState(small(), ()=>{
      check(HAND, 'マスの文字の読み方', ['１－２','3-12','道徳','総/学','企画',''].map(v=>{ const c = parseCell(v); return [c.kind, c.classes || c.subject || c.text || '']; }),
        [['class',['1-2']], ['class',['3-1','3-2']], ['homeroom','道徳'], ['homeroom','総/学'], ['duty','企画'], ['empty','']]);
    });
    withState(small(s=>{ s.base.c = { '1-1':'1-1', '1-2':'1-12' }; s.base.d = { '1-1':'1-1' }; s.base.a = { '1-3':'総/学', '1-4':'1-2' }; s.base.b = { '1-4':'1-2' }; }), ()=>{
      const tt = buildTimetable(), n = weeklyCounts(tt);
      check(HAND, '技術と家庭が同じコマは「技家」、0.5 ずつ数える', [tt.byClass['1-1']['1-1'].text, n['1-1']], ['技家', { 技術:1.5, 家庭:0.5, '総/学':1 }]);
      check(HAND, '合同「1-12」は、両方の学級に入る', [tt.byClass['1-1']['1-2'].text, tt.byClass['1-2']['1-2'].text], ['技','技']);
      check(HAND, 'ちがう教科が重なったら「重なり」', [tt.byClass['1-2']['1-4'].conflict, tt.issues.filter(x=>x.level==='err').length], [true, 1]);
    });

    // 行事予定の①〜⑥の記号。記号の表が無いとき・前の形(subject)・今の形(lesson + 教科)の3つとも、同じに読めること
    const row = ['2','道','●','行','欠','音'];
    const expect = [['数','lesson'], ['道','lesson'], ['●','tbd'], ['行','event'], ['欠','none'], ['音','lesson']];
    const oldCodes = [{code:'1',kind:'lesson'},{code:'2',kind:'lesson'},{code:'道',kind:'subject',subject:'道徳'},{code:'音',kind:'subject',subject:'音楽'},{code:'●',kind:'lesson',subject:''},{code:'行',kind:'event'},{code:'欠',kind:'absent'}];
    const newCodes = oldCodes.map(c=>c.kind==='subject' ? Object.assign({}, c, { kind:'lesson' }) : c);
    [['記号の表が無い古いファイル', null], ['前の形の記号の表', oldCodes], ['今の形の記号の表', newCodes]].forEach(([label, codes])=>{
      withState(small(s=>{ s.base.b = { '1-2':'1-1' }; s.events = eventsOf({ [MON]:{ periods:{ g1:row } } }, codes ? { periodCodes:codes } : {}); }), ()=>{
        const w = buildWeek(MON);
        check(HAND, '①〜⑥の読み方: '+label, cellsOf(w, '1-1', MON), expect);
        check(HAND, '「道」は担任、「音」は先生なし: '+label, [w.byClass['1-1'][MON][1].teacherIds, w.byClass['1-1'][MON][5].teacherIds], [['a'], []]);
      });
    });
    withState(small(s=>{ s.events = eventsOf({ [MON]:{ periods:{ g1:['◆','○','休','公','',''] } } }, { periodCodes:[{code:'◆',kind:'event'},{code:'○',kind:'lesson'},{code:'休',kind:'none'}] }); }), ()=>{
      check(HAND, '足した記号(◆=行事、休=数えない)と、表にない記号(公=未定の授業)', cellsOf(buildWeek(MON), '1-1', MON), [['◆','event'], ['○','tbd'], ['休','none'], ['公','tbd'], ['','none'], ['','none']]);
    });
    // 登校日と祝日
    withState(small(s=>{ s.events = eventsOf({ '2026-04-18':{ schoolDay:{ g1:true } }, '2026-04-14':{ schoolDay:{ g1:false }, eventsAnnual:'休業' } }); }), ()=>{
      const d = state.events.days;
      check(HAND, '登校日(ふつうの月曜・休みにした火曜・登校にした土曜・昭和の日)', [d[MON].school[1], d['2026-04-14'].school[1], d['2026-04-18'].school[1], d['2026-04-29'].school[1], d['2026-04-29'].hol], [true, false, true, false, '昭和の日']);
    });

    // 変動枠と週ごとの変更: 変更 > 変動枠の案 > 「変」
    const flexed = edit => small(s=>{
      s.base.a = { '1-1':'1-1' }; s.base.b = { '1-2':'1-1' };
      s.meta.flexSlots = [ { grade:1, key:'1-3' } ];
      s.events = eventsOf({ [MON]:{ periods:{ g1:['1','2','3','','',''] } } });
      edit && edit(s);
    });
    const third = ()=>{ const c = buildWeek(MON).byClass['1-1'][MON][2]; return [c.text, c.kind]; };
    withState(flexed(), ()=> check(HAND, '変動枠: 中身が決まっていない', third(), ['変','flexEmpty']));
    withState(flexed(s=>{ s.flex = { [MON]:{ '1-1':{ 2:'国' } } }; }), ()=> check(HAND, '変動枠: 案が入る', third(), ['国','lesson']));
    withState(flexed(s=>{ s.flex = { [MON]:{ '1-1':{ 2:'国' } } }; s.changes = { [MON]:{ '1-1':{ 2:'数' } } }; }), ()=> check(HAND, '変動枠: 手で直したものが優先', third(), ['数','lesson']));

    // 時数: 実績と予定の分け方、「総/学」は半分ずつ、行事・未定は教科と別
    withState(small(s=>{
      s.base.a = { '1-1':'1-1', '1-2':'総/学' };
      s.events = eventsOf({ [MON]:{ periods:{ g1:['1','2','行','●','',''] } }, '2026-04-20':{ periods:{ g1:['1','','','','',''] } } });
    }), ()=>{
      const b = tallyHours('2026-04-20').byClass['1-1'];
      check(HAND, '時数: 基準日より前は実績、その日からは予定', [b.actual, b.plan], [{ 国語:1, 総合:0.5, 特別活動:0.5, 行事:1, 未定:1 }, { 国語:1 }]);
    });

    // 日付のない時数: 総合は教科の行に、教科時数は合計にだけ足す。教科授業内の行事は合計から引く。●は合計に入り、行は入らない
    withState(small(s=>{
      s.base.a = { '1-1':'1-1', '1-2':'総/学' };
      s.events = eventsOf({ [MON]:{ periods:{ g1:['1','2','行','●','',''] } } }, {
        extraHourEntries:[{ kind:'総合', g1:2, g2:9, note:'夏' }, { kind:'総合', g1:3 }, { kind:'教科時数', g1:1.5 }, {}], eventHourEntries:[{ label:'身体計測', g1:1, g2:7 }, { label:'古い形', hours:2 }] });
    }), ()=>{
      const a = yearAdjust(1), t = tallyHours('2026-04-20');
      check(HAND, '授業枠以外の時数と、教科授業内の行事の読み方', [a.inSubject, a.rows.map(x=>[x.label, x.n])], [{ 総合:5 }, [['授業枠以外の時数(教科時数)',1.5], ['教科授業内に実施する行事',-3]]]);
      const row = (mode, name)=>{ const el = document.createElement('div'); el.innerHTML = hoursTableHtml(t, mode, 1); const tr = [...el.querySelectorAll('tbody tr')].find(x=>x.cells[0].textContent.startsWith(name)); return tr.cells[mode==='forecast' ? 2 : 1].textContent; };
      check(HAND, '日付のない時数は予測にだけ入る(総合・合計)', [row('forecast','総合'), row('forecast','合計'), row('actual','総合'), row('actual','合計')], ['5.5', '6.5', '0.5', '3']);
    });
    withState(small(s=>{ s.events = eventsOf({ [MON]:{ schoolDay:{ g1:false }, periods:{ g1:['1','','','','',''] } }, '2026-04-14':{ schoolDay:{ g1:false }, periods:{ g1:['行','欠','','','',''] } } }); }), ()=>
      check(HAND, '休みの日に①〜⑥の授業が残っている日を見つける', state.events.offPeriodDays, [MON]));
    withState(small(s=>{ s.events = eventsOf({}); delete s.events.extraHours; delete s.events.inClassEvents; }), ()=>
      check(HAND, '前の版で読み込んだ行事予定: 止まらずに、読み込み直しのお知らせを出す', [yearAdjust(1).rows, hoursNotesHtml(tallyHours('2026-04-20')).includes('読み込み直す')], [[], true]));

    // 過不足の書き方・Excel に出す行
    check(HAND, '過不足の書き方', [-12, 5, 0, -0.5, 0.1+0.2-0.3].map(overShortText), ['−12','＋5','±0','−0.5','±0']);
    const box = document.createElement('div'), merges = [];
    box.innerHTML = '<table><thead><tr><th rowspan="2">教科</th><th colspan="2">1組</th></tr><tr><th>予測</th><th>過不足</th></tr></thead><tbody><tr><th>国語</th><td>10.5</td>'+overShortTd(-2)+'</tr><tr class="h-total"><th>合計</th><td>10</td>'+overShortTd(3)+'</tr></tbody></table>';
    check(HAND, '画面の表から Excel の行を作る', [tableToRows(box.firstChild, 5, merges).map(r=>r.map(c=>[c.v, c.s])), merges],
      [[[['教科',1],['1組',1],['',1]], [['',1],['予測',1],['過不足',1]], [['国語',4],[10.5,6],[-2,9]], [['合計',5],[10,7],[3,10]]], ['A5:A6','B5:C5']]);

    // 教科が変わったとき
    const subj = (name, kind, ...aliases)=>({ name, kind, aliases });
    withState(small(s=>{ s.events = eventsOf({}, { subjects:[subj('国語','教科','国'), subj('技術','教科','技'), subj('家庭','教科','家'), subj('情報','教科','情'), subj('英語','教科','英','外国語'), subj('道徳','その他','道')] }); }), ()=>{
      check(HAND, '教科: 技術と家庭が分かれた・外国語が英語に変わった', ['技術','家庭','外国語','数学'].map(requiredNameOf), ['技術','家庭','英語','数学']);
      check(HAND, '教科: 合わない教科と、足りない教科のお知らせ', subjectMismatchNotes().map(x=>(x.match(/「[^」]+」/g)||[]).includes('「情報」')), [false, true]);
    });
    withState(small(), ()=> check(HAND, '教科: ふつうは「技術家庭」にまとめる', ['技術','家庭','外国語'].map(requiredNameOf), ['技術家庭','技術家庭','外国語']));

    // データファイル(.js)の形: 書いて読むと元に戻る・キーの名前に頼らない・以前の .json も読める
    const o = { app:'timetable', a:'「}; 」\n改行' };
    check(HAND, 'データファイルを書いて、読み戻す', [parseDataText(toDataJs(o, '時間割_2026年度')), parseDataText(toDataJs(o, '別の名前')), parseDataText(JSON.stringify(o))], [o, o, o]);
  }

  //////////////////// 2. 見本データの記録 ////////////////////
  function collectSnapshot(){
    const hours = t => { const out = {}; Object.keys(t.byClass).forEach(c=> out[c] = { actual:sorted(t.byClass[c].actual), plan:sorted(t.byClass[c].plan) }); return out; };
    const snap = {};
    const tt = buildTimetable();
    snap.weekly = {}; const wc = weeklyCounts(tt); Object.keys(wc).forEach(c=> snap.weekly[c] = sorted(wc[c]));
    snap.loads = {}; state.teachers.forEach(t=> snap.loads[teacherLabel(t)] = teacherLoad(t));
    // 月ごとの登校日の数(1年・2年・3年)と、祝日
    snap.schoolDays = {}; snap.holidays = {};
    Object.keys(state.events.days).sort().forEach(k=>{
      const d = state.events.days[k], m = k.slice(0, 7);
      const a = snap.schoolDays[m] = snap.schoolDays[m] || [0,0,0];
      [1,2,3].forEach(g=>{ if(d.school[g]) a[g-1]++; });
      if(d.hol) snap.holidays[k] = d.hol;
    });
    snap.hours = hours(tallyHours(BASE_DATE));
    // ふつうの週・変更のある週・3年だけずれる週・修学旅行の週
    snap.weeks = {};
    ['2026-04-06', '2026-06-01', '2026-06-08', '2026-10-12'].forEach(k=>{
      const w = buildWeek(k); snap.weeks[k] = {};
      w.classes.forEach(c=> snap.weeks[k][c.label] = w.dates.map(d=> w.byClass[c.id][d.key].map(x=>x.text || '・').join('')).join(' '));
      snap.weeks[k]['お知らせの数'] = w.issues.length;
    });
    // 変動枠の案を年度の途中から作ったあとの時数(案は見本にだけ入れて、終わったら消す)
    const keep = clone(state.flex);
    proposeFlex(BASE_DATE); subjectTeacherCache = null;
    snap.flexHours = hours(tallyHours(BASE_DATE));
    state.flex = keep;
    // 時数の表(画面と Excel に出るもの)の文字
    const t = tallyHours(BASE_DATE); snap.tables = {};
    [1,2,3].forEach(g=>{
      const el = document.createElement('div'); el.innerHTML = hoursTableHtml(t, 'forecast', g);
      [...el.querySelectorAll('tr')].forEach((tr, i)=>{ snap.tables[g+'年 '+(i+1)+'行目'] = [...tr.cells].map(c=>c.textContent).join('|'); });
    });
    return snap;
  }
  function sorted(o){ const out = {}; Object.keys(o).sort().forEach(k=> out[k] = Math.round(o[k]*100)/100); return out; }
  // 違うところを、場所の名前つきで並べる(多すぎると読めないので先頭だけ)
  function diffs(a, e, path, out){
    if(out.length >= 30) return out;
    if(a && e && typeof a==='object' && typeof e==='object') [...new Set([...Object.keys(a), ...Object.keys(e)])].forEach(k=> diffs(a[k], e[k], path ? path+' → '+k : k, out));
    else if(JSON.stringify(a) !== JSON.stringify(e)) out.push(path+': 記録 '+JSON.stringify(e)+' / 今 '+JSON.stringify(a));
    return out;
  }
  function snapshotCases(snap){
    const exp = window.TIMETABLE_EXPECTED;
    if(!exp){ results.push({ group:SNAP, name:'記録(tests/expected.js)が読めません', ok:false, detail:'「今の結果を正しい答えとして保存」で作ってください' }); return; }
    const label = { weekly:'1週間のコマ数', loads:'先生ごとの授業数', schoolDays:'月ごとの登校日', holidays:'祝日', hours:'時数(1年分)', weeks:'週時間割', flexHours:'変動枠の案を作ったあとの時数', tables:'時数の表の文字(合計・過不足)' };
    Object.keys(label).forEach(k=>{ const d = diffs(snap[k], exp[k], '', []); results.push({ group:SNAP, name:label[k], ok:!d.length, detail:d.join('\n') }); });
  }

  //////////////////// 3. 時間割を組む ////////////////////
  async function buildCases(){
    const b = state.build = emptyBuild();
    b.lessons = lessonsFromBase(); b.blocked = blockedFromBase();
    // 特別教室・勤務日の限られた先生・先生の1日の上限を付ける
    b.rooms = [ { name:'理科室', count:2 }, { name:'音楽室', count:1 } ];
    b.lessons.forEach(l=>{ if(l.subject==='理科') l.room = '理科室'; if(l.subject==='音楽') l.room = '音楽室'; });
    const part = state.teachers.find(t=>t.subject==='技術');
    slotList().forEach(s=>{ if(![3,4].includes(s.wd)) (b.blocked[part.id] = b.blocked[part.id] || {})[s.key] = '勤務外'; });
    b.rules.maxTeacherPerDay = 5;
    check(BUILD, '担当表は、今の基本時間割と同じ時数', state.teachers.map(t=>b.lessons.filter(l=>l.teachers.includes(t.id)).reduce((a,l)=>a+l.perWeek, 0)), state.teachers.map(teacherLoad));
    check(BUILD, '組めない入力は、見本にはない', buildCheck().errs, []);
    const verify = (name)=>{
      const pr = b.proposal, v = proposalView(pr);
      check(BUILD, name+': 先生・学級・教室の重なりがない', v.issues, []);
      check(BUILD, name+': 週の時数が担当表と同じ', b.lessons.filter(l=>(pr.placements[l.id]||[]).length !== l.perWeek).map(lessonLabel), []);
      check(BUILD, name+': 入れない時間に入っていない', b.lessons.filter(l=>l.teachers.some(t=>pr.placements[l.id].some(k=>(b.blocked[t]||{})[k]))).map(lessonLabel), []);
      check(BUILD, name+': 学年でそろえる授業が同じ時間', syncGroups().filter(g=>new Set(g.lessons.map(l=>pr.placements[l.id].slice().sort().join())).size>1).map(g=>g.grade+'年'+g.subject), []);
    };
    b.proposal = await buildSolve(null, { stop:false });
    verify('はじめの案');
    // 2つのコマを固定して組み直す
    const pins = [ b.lessons.find(l=>!l.sync), b.lessons.find(l=>l.sync) ].map(l=>[l.id, b.proposal.placements[l.id][0]]);
    pins.forEach(([id, key])=> togglePin(id, key));
    b.proposal = await buildSolve(null, { stop:false });
    verify('固定して組み直し');
    check(BUILD, '固定したコマが動いていない', pins.map(([id, key])=>b.proposal.placements[id].includes(key)), [true, true]);
  }

  //////////////////// 結果の表示 ////////////////////
  function show(snap){
    const ng = results.filter(r=>!r.ok).length, color = ok => ok ? '#2e7d32' : '#c0392b';
    const box = document.createElement('div');
    box.id = 'checkResult';
    box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:999;width:560px;max-width:calc(100vw - 24px);max-height:70vh;overflow:auto;background:#fff;border:3px solid '+color(!ng)+';border-radius:10px;padding:12px 14px;font-size:14px;box-shadow:0 4px 18px rgba(0,0,0,.25);';
    let last = '';
    box.innerHTML = '<div style="font-size:17px;font-weight:bold;color:'+color(!ng)+'">計算の自動チェック: '+(ng ? ng+'件 合いません' : 'すべて合っています('+results.length+'件)')+'</div>'
      + results.map(r=>{
        const head = r.group!==last ? '<div style="margin-top:8px;font-weight:bold">'+esc(r.group)+'</div>' : ''; last = r.group;
        return head+'<div style="color:'+color(r.ok)+'">'+(r.ok?'○':'×')+' '+esc(r.name)+'</div>'
          + (r.detail ? '<pre style="white-space:pre-wrap;margin:2px 0 4px 16px;font-size:12px;color:#555">'+esc(r.detail)+'</pre>' : '');
      }).join('')
      + '<div class="line"><button id="checkSave">今の結果を正しい答えとして保存(expected.js)</button><button id="checkClose">閉じる</button></div>'
      + '<div style="font-size:12px;color:#666">保存は、わざと計算を変えて、結果を確かめたときだけ。書き出したファイルで tests/expected.js を置き換えます。</div>';
    document.body.appendChild(box);
    $('checkClose').onclick = ()=> box.remove();
    $('checkSave').onclick = ()=> downloadText(expectedText(snap), 'expected.js');
  }
  function expectedText(snap){
    return '// 計算の自動チェックの答え(見本データの記録)。tests/check.js の「今の結果を正しい答えとして保存」で作る。手で直さない\n'
      + 'window.TIMETABLE_EXPECTED = ' + JSON.stringify(snap, null, 1) + ';\n';
  }

  window.runTimetableCheck = async function(){
    results.length = 0;
    const run = async (group, fn)=>{ try{ return await fn(); }catch(e){ results.push({ group, name:'途中でエラー', ok:false, detail:String(e && e.stack || e) }); } };
    state = makeSample(FY);   // 見本を2026年度に固定する
    await run(HAND, handCases);
    const snap = await run(SNAP, ()=>{ const s = collectSnapshot(); snapshotCases(s); return s; });
    await run(BUILD, buildCases);
    renderAll();
    show(snap);
    window.CHECK_RESULTS = results;                 // 開発者が画面の外から見るため
    window.CHECK_EXPECTED_TEXT = snap && expectedText(snap);
    return results;
  };
})();
