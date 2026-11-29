// Original native view; no WebView, remote modules, account or credential inputs.
const translator = createTranslatorController({
  languages:LANGUAGES, fetch:(...args)=>fetch(...args),
  storage:localStorage, setTimeout:(fn,ms)=>setTimeout(fn,ms), clearTimeout:handle=>clearTimeout(handle),
  invalidate:()=>$metrix.invalidate(), waitUntil:task=>$metrix.waitUntil(task)
});
function element(type,props={},children=[]) {
  return {type,props,children:children.filter(x=>x!==null && x!==undefined && x!==false)};
}
function label(text,props={}) {return element('Text',{text,fontSize:12,textColor:'text',wrap:true,...props});}
function action(key,text,onClick,props={}) {return element('Button',{key,text,onClick,...props});}
async function copyTranslation() {
  if (!translator.ready()) return;
  const value=translator.state.translation;
  try {
    await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([value],{type:'text/plain'})})]);
    translator.notice('已复制译文。');
  } catch {translator.notice('复制失败，请检查此看板的剪贴板权限。');}
}
function render() {
  const s=translator.state;
  const busy=s.status==='waiting' || s.status==='loading';
  const status=s.error || s.notice || ({idle:'输入文本后自动翻译',waiting:'停止输入约 0.9 秒后翻译…',loading:'Glosbe 正在翻译…',composing:'正在输入，完成后自动翻译',done:'翻译完成',identity:'源语言与目标语言相同，原样显示'}[s.status] || '');
  const selection=(key,value,caption)=>element('Select',{key,items:LANGUAGES,value,label:caption,grow:1,minWidth:0,onChange:v=>translator.language(key==='source-language'?'source':'target',v)});
  return {
    tray:{icon:TRANSLATE_ICON,iconTemplate:true,title:'译',tooltip:'Glosbe 自动翻译',menu:[
      {label:'打开翻译窗口',onClick:()=>$metrix.panel.open()},
      {label:'清空文本',onClick:()=>translator.clear(),disabled:!s.text}
    ]},
    panel:element('Column',{key:'translator-panel',preferredWidth:440,preferredHeight:610,minWidth:360,minHeight:500,fill:true,safeArea:true,padding:16,gap:10},[
      element('Row',{alignItems:'center',gap:8,fillWidth:true},[
        label('Glosbe 翻译',{fontSize:19,fontWeight:650,grow:1}),
        element('Badge',{text:'自动翻译'})
      ]),
      element('Row',{gap:8,alignItems:'center',fillWidth:true},[
        selection('source-language',s.source,'源语言'),
        action('swap-languages','⇄',()=>translator.swap(),{width:42,label:'互换源语言与目标语言',tooltip:'互换语言'}),
        selection('target-language',s.target,'目标语言')
      ]),
      element('Row',{gap:8,alignItems:'center',fillWidth:true},[
        label('原文',{fontWeight:600,grow:1}),
        label(translator.count()+' / 5000',{fontSize:11,textColor:translator.count()>5000?'danger':'textMuted'}),
        action('clear-text','清空',()=>translator.clear(),{disabled:!s.text})
      ]),
      element('TextArea',{key:'source-text',value:s.text,placeholder:'输入或粘贴文本，停止输入后自动翻译…',label:'原文',fontSize:15,fillWidth:true,grow:1,minHeight:110,onChange:value=>translator.input(value),onComposingChange:value=>translator.composition(value)}),
      label(status,{key:'translation-status',fontSize:11,textColor:s.error?'danger':s.notice?'accent':'textMuted',maxLines:2,minHeight:16}),
      element('Row',{gap:8,alignItems:'center',fillWidth:true},[
        label('译文',{fontWeight:600,grow:1}),
        action('retry-translation','重译',()=>translator.retry(),{disabled:busy || s.composing || !s.text.trim() || translator.count()>5000}),
        action('copy-translation','复制译文',copyTranslation,{disabled:!translator.ready()})
      ]),
      element('TextArea',{key:'translation-text',value:s.translation,readOnly:true,placeholder:s.error?'翻译失败，可点击“重译”':'译文将在这里显示',label:'译文（只读）',fontSize:15,fillWidth:true,grow:1,minHeight:130}),
      label('文本发送至 Glosbe；不保存原文和译文。',{fontSize:11,textColor:'textMuted'})
    ])
  };
}
export default {
  render,
  scheduled() { /* No polling, startup translations, clipboard reads or history. */ },
  event(name,payload) {
    if (name==='lifecycle' && payload?.type==='start') translator.start();
    else if (name==='lifecycle' && payload?.type==='stop') translator.stop();
    else if (name==='open') return $metrix.panel.open();
  }
};
