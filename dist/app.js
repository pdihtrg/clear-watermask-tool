/* All file contents remain in this browser. */
const $ = id => document.getElementById(id);
const items = [];
let busy = false, toastTimer;
function toast(message) { $('toast').textContent = message; $('toast').style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').style.display = 'none', 4500); }
function settings() {
  const format = $('format').value;
  const limit = Number($('limit').value);
  if (format !== 'svg' && (!Number.isInteger(limit) || limit < 256 || limit > 16384)) throw Error('Giới hạn cạnh phải từ 256 đến 16384 px.');
  return {format, scale:Number($('scale').value), limit, white:$('background').value === 'white', clean:$('clean').checked, words:$('keywords').value.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean)};
}
function cleanSVG(source, options) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('SVG chứa DTD/ENTITY không được hỗ trợ.');
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') throw Error('File SVG không hợp lệ.');
  let removed = 0;
  const words = ['visual paradigm enterprise [evaluation copy]', ...options.words];
  for (const node of [...root.querySelectorAll('*')]) {
    if (!root.contains(node)) continue;
    if (options.clean && (/water[-_ ]?mark/i.test(`${node.id} ${node.getAttribute('class') || ''}`) || (node.localName === 'text' && words.some(word => node.textContent.toLowerCase().includes(word))))) { node.remove(); removed++; continue; }
    if (['script','foreignObject','animate','animateMotion','animateTransform','set'].includes(node.localName)) { node.remove(); continue; }
    for (const attr of [...node.attributes]) {
      if (/^on/i.test(attr.name)) node.removeAttributeNode(attr);
      else if (attr.localName === 'href' && !attr.value.startsWith('#') && !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(attr.value)) throw Error('SVG có tài nguyên liên kết ngoài. Hãy nhúng ảnh vào SVG trước.');
      else if (/@import|url\(\s*['"]?(?!#)/i.test(attr.value)) throw Error('SVG có tài nguyên CSS liên kết ngoài.');
    }
    if (node.localName === 'style' && /@import|url\(\s*['"]?(?!#)/i.test(node.textContent)) throw Error('SVG có tài nguyên CSS liên kết ngoài.');
  }
  for (const attr of [...root.attributes]) if (/^on/i.test(attr.name)) root.removeAttributeNode(attr);
  // Some desktop exporters use lowercase viewbox; normalize it for browsers.
  if (!root.hasAttribute('viewBox') && root.hasAttribute('viewbox')) { root.setAttribute('viewBox', root.getAttribute('viewbox')); root.removeAttribute('viewbox'); }
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  function length(value) { const m = /^([\d.]+)(px|pt|pc|in|cm|mm)?$/.exec((value || '').trim()); return m ? Number(m[1]) * ({px:1,pt:96/72,pc:16,in:96,cm:96/2.54,mm:96/25.4}[m[2]] || 1) : 0; }
  let w = length(root.getAttribute('width')), h = length(root.getAttribute('height'));
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) { w ||= h ? h*vb[2]/vb[3] : vb[2]; h ||= w*vb[3]/vb[2]; }
  if (!(w > 0 && h > 0 && Number.isFinite(w+h))) throw Error('SVG thiếu kích thước hoặc viewBox hợp lệ.');
  const factor = Math.min(options.scale, options.limit/Math.max(w,h), Math.sqrt(32_000_000/(w*h)));
  const width = Math.max(1,Math.round(w*factor)), height = Math.max(1,Math.round(h*factor));
  root.setAttribute('width', w); root.setAttribute('height', h);
  return {svg:new XMLSerializer().serializeToString(root), width, height, removed};
}
const SVG_NS='http://www.w3.org/2000/svg';
function pointsOf(value) { return (value.match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi)||[]).map(Number).reduce((a,n,i,v)=>{if(i%2===0)a.push({x:n,y:v[i+1]});return a;},[]); }
function cleanPoints(points) {
  const p=points.filter((v,i)=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&(!i||v.x!==points[i-1].x||v.y!==points[i-1].y));
  if(p.length>1&&p[0].x===p.at(-1).x&&p[0].y===p.at(-1).y)p.pop();
  let changed=true; while(changed&&p.length>=4){changed=false;for(let i=0;i<p.length;i++){const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length];if((a.x===b.x&&b.x===c.x)||(a.y===b.y&&b.y===c.y)){p.splice(i,1);changed=true;break;}}}
  if(p.length<4||p.some((v,i)=>{const n=p[(i+1)%p.length];return v.x!==n.x&&v.y!==n.y;}))throw Error('Khung cần có ít nhất 4 đỉnh và mọi cạnh phải ngang hoặc dọc.');
  return p;
}
function badgePoint(points) { return points.reduce((best,p)=>p.y<best.y||p.y===best.y&&p.x<best.x?p:best,points[0]); }
function readFrames(source) {
  const doc=new DOMParser().parseFromString(source,'image/svg+xml');
  return [...doc.querySelectorAll('g[id^="changelog-highlight-"]')].map((g,i)=>{const shape=[...g.children].find(n=>n.localName==='rect'||n.localName==='polygon');if(!shape)return null;
    if(shape.localName==='polygon')return {id:g.id,points:cleanPoints(pointsOf(shape.getAttribute('points')||'')),badge:i+1};
    const x=Number(shape.getAttribute('x')||0),y=Number(shape.getAttribute('y')||0),w=Number(shape.getAttribute('width')),h=Number(shape.getAttribute('height'));
    return {id:g.id,points:cleanPoints([{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]),badge:i+1};
  }).filter(Boolean);
}
function writeFrames(source,frames) {
  const doc=new DOMParser().parseFromString(source,'image/svg+xml'),root=doc.documentElement;
  for(const g of [...root.querySelectorAll('g[id^="changelog-highlight-"]')])g.remove();
  frames.forEach((frame,i)=>{const g=doc.createElementNS(SVG_NS,'g');g.setAttribute('id',`changelog-highlight-${i+1}`);
    const poly=doc.createElementNS(SVG_NS,'polygon');poly.setAttribute('points',cleanPoints(frame.points).map(p=>`${p.x},${p.y}`).join(' '));poly.setAttribute('fill','none');poly.setAttribute('stroke','#C62828');poly.setAttribute('stroke-opacity','1');poly.setAttribute('stroke-width','2.5');poly.setAttribute('stroke-linejoin','round');g.append(poly);
    const {x,y}=badgePoint(frame.points),badge=doc.createElementNS(SVG_NS,'rect');badge.setAttribute('x',x-14);badge.setAttribute('y',y-14);badge.setAttribute('width','28');badge.setAttribute('height','28');badge.setAttribute('rx','5');badge.setAttribute('fill','#C62828');badge.setAttribute('fill-opacity','1');badge.setAttribute('stroke','#C62828');badge.setAttribute('stroke-opacity','1');badge.setAttribute('stroke-width','1');
    const text=doc.createElementNS(SVG_NS,'text');text.setAttribute('x',x);text.setAttribute('y',y);text.setAttribute('fill','#fff');text.setAttribute('fill-opacity','1');text.setAttribute('stroke','#C62828');text.setAttribute('stroke-opacity','1');text.setAttribute('font-family','Arial,sans-serif');text.setAttribute('font-size','16');text.setAttribute('font-weight','700');text.setAttribute('text-anchor','middle');text.setAttribute('dominant-baseline','central');text.textContent=String(i+1);g.append(badge,text);root.append(g);
  });
  return new XMLSerializer().serializeToString(root);
}
async function render(item, options) {
  if (item.url) URL.revokeObjectURL(item.url);
  item.url = null; item.blob = null; item.error = null;
  try {
    item.source ??= await item.file.text();
    const result = cleanSVG(item.source, options);
    if (options.format === 'svg') {
      const blob = new Blob([result.svg], {type:'image/svg+xml;charset=utf-8'});
      Object.assign(item, result, {blob, copyBlob:null, format:'svg', url:URL.createObjectURL(blob)});
      return;
    }
    const url = URL.createObjectURL(new Blob([result.svg], {type:'image/svg+xml'}));
    try {
      const img = new Image();
      await new Promise((resolve,reject) => { img.onload = resolve; img.onerror = () => reject(Error('Không thể dựng ảnh SVG.')); img.src = url; });
      const canvas = document.createElement('canvas'); canvas.width = result.width; canvas.height = result.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Trình duyệt không hỗ trợ Canvas.');
      if (options.white || options.format === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); }
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const mime = options.format === 'jpg' ? 'image/jpeg' : 'image/png';
      const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, 0.94));
      const copyBlob = options.format === 'jpg' ? await new Promise(resolve => canvas.toBlob(resolve, 'image/png')) : blob;
      canvas.width = canvas.height = 0;
      if (!blob) throw Error('Không đủ bộ nhớ để xuất PNG. Hãy giảm độ phân giải.');
      if (!copyBlob) throw Error('Không thể tạo ảnh để sao chép.');
      Object.assign(item, result, {blob, copyBlob, format:options.format, url:URL.createObjectURL(blob)});
    } finally { URL.revokeObjectURL(url); }
  } catch (error) { item.error = error.message; }
}
function download(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
function update() {
  $('list').replaceChildren(); $('count').textContent = items.length; $('empty').hidden = items.length > 0;
  $('clear').disabled = $('rerender').disabled = busy || !items.length;
  $('format').disabled = busy;
  $('downloadAll').disabled = busy || !items.some(i => i.blob);
  $('files').disabled = busy;
  for (const item of items) {
    const card = document.createElement('article'); card.className = 'card';
    const preview = document.createElement('div'); preview.className = 'preview';
    if (item.url) { const img = new Image(); img.src = item.url; img.alt = 'Bản xuất ' + item.file.name; preview.append(img); preview.title = 'Click để phóng to & chỉnh khung đỏ'; preview.onclick = () => openRedBoxEditor(item); }
    else preview.textContent = item.error ? 'Không thể xử lý' : 'Đang xử lý…';
    const info = document.createElement('div'); info.className = 'cardinfo';
    const name = document.createElement('p'); name.className = 'filename'; name.textContent = item.name; name.title = item.name;
    const meta = document.createElement('p'); meta.className = item.error ? 'error' : 'meta';
    meta.textContent = item.error || (item.blob ? `${item.width} × ${item.height} px · Xoá ${item.removed} phần tử watermark` : 'Đang chuyển đổi');
    info.append(name,meta);
    if (item.blob) {
      const actions = document.createElement('div'); actions.className = 'cardactions';
      const save = document.createElement('button'); save.textContent = `Tải ${item.format.toUpperCase()} ↓`; save.onclick = () => download(item.blob,item.name);
      const copy = document.createElement('button'); copy.className = 'secondary'; copy.textContent = item.format === 'svg' ? 'Copy mã SVG' : 'Copy ảnh PNG';
      copy.onclick = async () => { try { if (item.format === 'svg') { await navigator.clipboard.writeText(await item.blob.text()); toast('Đã copy mã SVG.'); } else { if (!navigator.clipboard?.write || !window.ClipboardItem) throw Error('Hãy mở web bằng HTTPS hoặc localhost trên Chrome/Edge để copy ảnh.'); await navigator.clipboard.write([new ClipboardItem({'image/png':item.copyBlob})]); toast('Đã copy ảnh PNG. Dán bằng Ctrl+V.'); } } catch (error) { toast(error.name === 'NotAllowedError' ? 'Chưa được cấp quyền clipboard. Bạn có thể tải file hoặc cho phép sao chép trong trình duyệt.' : error.message); } };
      const redbox = document.createElement('button'); redbox.className = 'secondary'; redbox.textContent = 'Khung đỏ';
      redbox.onclick = () => openRedBoxEditor(item);
      actions.append(save,copy,redbox); info.append(actions);
    }
    const edit = document.createElement('details'); edit.className = 'element-editor';
    const summary = document.createElement('summary'); summary.textContent = 'Chọn phần tử cần xoá'; edit.append(summary);
    edit.addEventListener('toggle', () => { if (edit.open && !edit.dataset.loaded) loadElementChoices(item, edit); });
    const frames=document.createElement('details');frames.className='frame-editor';const frameSummary=document.createElement('summary');frameSummary.textContent='Khung đỏ · vẽ và tuỳ chỉnh';frames.append(frameSummary);
    frames.addEventListener('toggle',()=>{if(frames.open&&!frames.dataset.loaded)loadFrameEditor(item,frames);});
    card.append(preview,info,frames,edit); $('list').append(card);
  }
}
function loadFrameEditor(item,editor) {
  editor.dataset.loaded='1';try{item.frames??=readFrames(item.source);}catch(e){editor.append(document.createTextNode(e.message));return;}
  const toolbar=document.createElement('div');toolbar.className='frame-tools';
  const add=document.createElement('button');add.className='secondary';add.textContent='+ Vẽ khung chữ nhật';
  const split=document.createElement('button');split.className='secondary';split.textContent='Bẻ góc cạnh đã chọn';split.disabled=true;
  const remove=document.createElement('button');remove.className='text';remove.textContent='Xoá khung đã chọn';remove.disabled=true;
  const apply=document.createElement('button');apply.textContent='Áp dụng vào bản xuất';
  toolbar.append(add,split,remove,apply);const help=document.createElement('p');help.className='hint';help.textContent='Bấm “Vẽ khung chữ nhật” rồi kéo vùng cần khoanh. Kéo phần trong để di chuyển; kéo tay nắm cạnh hoặc nhấp đúp cạnh để tạo bậc.';
  const viewport=document.createElement('div');viewport.className='frame-viewport';editor.append(toolbar,help,viewport);
  const doc=new DOMParser().parseFromString(cleanSVG(item.source,settings()).svg,'image/svg+xml'),root=doc.documentElement;
  if(!root.hasAttribute('viewBox'))root.setAttribute('viewBox',`0 0 ${Number(root.getAttribute('width'))||1000} ${Number(root.getAttribute('height'))||1000}`);
  root.removeAttribute('width');root.removeAttribute('height');root.setAttribute('preserveAspectRatio','xMidYMid meet');
  for(const g of [...root.querySelectorAll('g[id^="changelog-highlight-"]')])g.remove();
  const svg=document.importNode(root,true);viewport.replaceChildren(svg);svg.classList.add('frame-canvas');
  let selected=-1,drag=null,selectedEdge=-1,drawMode=false;
  const vb=(svg.getAttribute('viewBox')||`0 0 ${Number(svg.getAttribute('width'))||1000} ${Number(svg.getAttribute('height'))||1000}`).trim().split(/[ ,]+/).map(Number);svg.setAttribute('viewBox',vb.join(' '));
  const overlay=document.createElementNS(SVG_NS,'g');overlay.classList.add('frame-overlay');svg.append(overlay);
  function cursorPoint(e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const q=p.matrixTransform(svg.getScreenCTM().inverse());return {x:q.x,y:q.y};}
  function draw(){overlay.replaceChildren();item.frames.forEach((frame,fi)=>{const p=cleanPoints(frame.points);frame.points=p;const group=document.createElementNS(SVG_NS,'g');group.dataset.frame=fi;
    const shape=document.createElementNS(SVG_NS,'polygon');shape.setAttribute('points',p.map(v=>`${v.x},${v.y}`).join(' '));shape.setAttribute('fill','#C62828');shape.setAttribute('fill-opacity','0');shape.setAttribute('stroke','#C62828');shape.setAttribute('stroke-width','2.5');shape.setAttribute('stroke-linejoin','round');shape.setAttribute('vector-effect','non-scaling-stroke');shape.classList.add('frame-hit');group.append(shape);
    const badge=badgePoint(p),badgeSize=Math.max(vb[2],vb[3])*.018,badgeRect=document.createElementNS(SVG_NS,'rect'),text=document.createElementNS(SVG_NS,'text');badgeRect.setAttribute('x',badge.x-badgeSize/2);badgeRect.setAttribute('y',badge.y-badgeSize/2);badgeRect.setAttribute('width',badgeSize);badgeRect.setAttribute('height',badgeSize);badgeRect.setAttribute('rx',badgeSize*.18);badgeRect.setAttribute('fill','#C62828');badgeRect.setAttribute('stroke','#C62828');badgeRect.setAttribute('stroke-width','1');badgeRect.setAttribute('vector-effect','non-scaling-stroke');text.setAttribute('x',badge.x);text.setAttribute('y',badge.y);text.setAttribute('fill','#fff');text.setAttribute('font-size',String(badgeSize*.58));text.setAttribute('font-weight','700');text.setAttribute('font-family','Arial,sans-serif');text.setAttribute('text-anchor','middle');text.setAttribute('dominant-baseline','central');text.textContent=String(fi+1);group.append(badgeRect,text);
    if(fi===selected)p.forEach((a,i)=>{const b=p[(i+1)%p.length],handle=document.createElementNS(SVG_NS,'circle');handle.dataset.edge=i;handle.setAttribute('cx',(a.x+b.x)/2);handle.setAttribute('cy',(a.y+b.y)/2);handle.setAttribute('r',Math.max(vb[2],vb[3])*.008);handle.setAttribute('fill',i===selectedEdge?'#8E1B1B':'#C62828');handle.setAttribute('stroke','#fff');handle.setAttribute('stroke-width','2');handle.setAttribute('vector-effect','non-scaling-stroke');handle.classList.add('edge-handle');group.append(handle);});
    overlay.append(group);
  });remove.disabled=selected<0;split.disabled=selected<0||selectedEdge<0;}
  add.onclick=()=>{drawMode=!drawMode;svg.classList.toggle('drawing-frame',drawMode);help.textContent=drawMode?'Kéo trên sơ đồ để vẽ khung. Nhấn nút lần nữa để huỷ.':'Bấm “Vẽ khung chữ nhật” rồi kéo vùng cần khoanh. Kéo phần trong để di chuyển; kéo tay nắm cạnh hoặc nhấp đúp cạnh để tạo bậc.';};
  remove.onclick=()=>{if(selected<0)return;item.frames.splice(selected,1);selected=Math.min(selected,item.frames.length-1);selectedEdge=-1;draw();};
  function splitEdge(fi,ei){const p=item.frames[fi].points,a=p[ei],b=p[(ei+1)%p.length],horizontal=a.y===b.y,sign=(horizontal?1:-1)*(b[horizontal?'x':'y']>a[horizontal?'x':'y']?1:-1),depth=(horizontal?vb[3]:vb[2])*.035;
    const at=(t,offset=0)=>horizontal?{x:a.x+(b.x-a.x)*t,y:a.y+offset}:{x:a.x+offset,y:a.y+(b.y-a.y)*t};const next=[...p.slice(0,ei+1),at(.34),at(.34,depth*sign),at(.66,depth*sign),at(.66),...p.slice(ei+1)];item.frames[fi].points=cleanPoints(next);selectedEdge=-1;draw();}
  split.onclick=()=>{if(selected>=0&&selectedEdge>=0)splitEdge(selected,selectedEdge);};
  apply.onclick=async()=>{try{item.source=writeFrames(item.source,item.frames);editor.dataset.loaded='';editor.replaceChildren();const card=editor.closest('.card');card?.querySelector('.element-editor')?.removeAttribute('data-loaded');await process([item],settings());editor.open=true;toast('Đã áp dụng khung đỏ vào bản xuất.');}catch(e){toast(e.message);}};
  svg.addEventListener('pointerdown',e=>{const q=cursorPoint(e);if(drawMode){const fi=item.frames.length;item.frames.push({points:[q,{x:q.x+1,y:q.y},{x:q.x+1,y:q.y+1},{x:q.x,y:q.y+1}]});selected=fi;selectedEdge=-1;drag={type:'draw',fi,start:q};svg.setPointerCapture(e.pointerId);return;}
    const handle=e.target.closest('.edge-handle'),group=e.target.closest('[data-frame]');if(!group)return;const fi=Number(group.dataset.frame);if(handle){selected=fi;selectedEdge=Number(handle.dataset.edge);drag={type:'edge',fi,ei:selectedEdge,start:q,points:item.frames[fi].points.map(p=>({...p}))};draw();}else{selected=fi;selectedEdge=-1;drag={type:'move',fi,start:q,points:item.frames[fi].points.map(p=>({...p}))};draw();}svg.setPointerCapture(e.pointerId);});
  svg.addEventListener('pointermove',e=>{if(!drag)return;const q=cursorPoint(e),dx=q.x-drag.start.x,dy=q.y-drag.start.y,frame=item.frames[drag.fi];if(drag.type==='draw'){const x0=drag.start.x,y0=drag.start.y,x1=q.x,y1=q.y;if(Math.abs(x1-x0)<.01||Math.abs(y1-y0)<.01)return;frame.points=[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];}else{frame.points=drag.points.map(p=>({...p}));if(drag.type==='move')frame.points=frame.points.map(p=>({x:p.x+dx,y:p.y+dy}));else{const a=drag.points[drag.ei],b=drag.points[(drag.ei+1)%drag.points.length];for(const index of [drag.ei,(drag.ei+1)%drag.points.length])if(a.y===b.y)frame.points[index].y+=dy;else frame.points[index].x+=dx;}}draw();});
  svg.addEventListener('pointerup',()=>{if(drag?.type==='draw'){const p=item.frames[drag.fi].points,w=Math.abs(p[1].x-p[0].x),h=Math.abs(p[2].y-p[1].y);if(w<1||h<1){item.frames.splice(drag.fi,1);selected=-1;}drawMode=false;svg.classList.remove('drawing-frame');help.textContent='Bấm “Vẽ khung chữ nhật” rồi kéo vùng cần khoanh. Kéo phần trong để di chuyển; kéo tay nắm cạnh hoặc nhấp đúp cạnh để tạo bậc.';}drag=null;});svg.addEventListener('pointercancel',()=>{drag=null;});svg.addEventListener('dblclick',e=>{const group=e.target.closest('[data-frame]');if(!group)return;const fi=Number(group.dataset.frame),p=item.frames[fi].points,q=cursorPoint(e);let best=Infinity,edge=-1;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],d=a.x===b.x?Math.abs(q.x-a.x):Math.abs(q.y-a.y);if(d<best){best=d;edge=i;}}selected=fi;selectedEdge=edge;splitEdge(fi,edge);});draw();
}
function elementPath(node) {
  const path=[];
  while (node.parentElement) { path.unshift([...node.parentElement.children].indexOf(node)); node=node.parentElement; }
  return path;
}
function loadElementChoices(item, editor) {
  editor.dataset.loaded='1';
  const doc=new DOMParser().parseFromString(item.source,'image/svg+xml'), root=doc.documentElement;
  if (doc.querySelector('parsererror')) { editor.append('Không thể đọc cấu trúc SVG.'); return; }
  const list=document.createElement('div'); list.className='element-list';
  for (const node of root.querySelectorAll('*')) {
    const path=elementPath(node), text=(node.textContent||'').trim().replace(/\s+/g,' ').slice(0,70);
    const desc=[node.localName,node.id&&`#${node.id}`,node.getAttribute('class')&&`.${node.getAttribute('class')}`,text].filter(Boolean).join(' · ');
    const label=document.createElement('label'); label.className='element-choice';
    const check=document.createElement('input'); check.type='checkbox'; check.value=path.join('.');
    const title=document.createElement('span'); title.textContent=desc; title.title=desc;
    label.append(check,title); list.append(label);
  }
  const remove=document.createElement('button'); remove.className='secondary'; remove.textContent='Xoá phần tử đã chọn';
  remove.onclick=async()=>{
    const paths=[...list.querySelectorAll('input:checked')].map(input=>input.value.split('.').map(Number));
    if (!paths.length) return toast('Hãy chọn ít nhất một phần tử.');
    const fresh=new DOMParser().parseFromString(item.source,'image/svg+xml'), svg=fresh.documentElement;
    const nodes=paths.map(path=>path.reduce((parent,index)=>parent?.children[index],svg)).filter(Boolean);
    const chosen=new Set(nodes), removed=nodes.filter(node=>![...chosen].some(parent=>parent!==node&&parent.contains(node)));
    for (const node of removed) node.remove();
    item.manualRemoved=(item.manualRemoved||0)+removed.length;
    item.source=new XMLSerializer().serializeToString(svg);
    const options=settings();
    await process([item],options);
  };
  editor.append(list,remove);
}
async function process(batch, options) {
  busy = true; update();
  try { for (let n=0;n<batch.length;n++) { $('status').textContent = `Đang xử lý ${n+1}/${batch.length}: ${batch[n].file.name}`; await render(batch[n],options); update(); } }
  finally { busy = false; update(); const ok = items.filter(i=>i.blob).length; $('status').textContent = `Hoàn tất ${ok}/${items.length} file ${options.format.toUpperCase()}${ok < items.length ? ' · Xem lỗi tại từng file' : ' · Sẵn sàng tải hoặc copy'}.`; }
}
async function addFiles(files) {
  if (busy) return toast('Đợi lượt xử lý hiện tại hoàn tất.');
  let options; try { options = settings(); } catch(e) { return toast(e.message); }
  const batch = [];
  for (const file of files) {
    if (!/\.svg$/i.test(file.name)) { toast('Chỉ nhận file .svg.'); continue; }
    const stem = file.name.replace(/\.svg$/i,''), ext = options.format, base = `${stem}.${ext}`; let name=base, n=2;
    while (items.some(i=>i.name === name)) name = `${stem}_${n++}.${ext}`;
    const item = {file,name}; items.push(item); batch.push(item);
  }
  if (batch.length) await process(batch,options);
}
$('files').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('drop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('files').click(); } };
for (const type of ['dragenter','dragover']) $('drop').addEventListener(type,e=>{e.preventDefault();$('drop').classList.add('over');});
for (const type of ['dragleave','drop']) $('drop').addEventListener(type,e=>{e.preventDefault();$('drop').classList.remove('over');});
$('drop').addEventListener('drop',e=>addFiles([...e.dataTransfer.files]));
window.addEventListener('dragover',e=>e.preventDefault()); window.addEventListener('drop',e=>e.preventDefault());
$('clear').onclick = () => { for(const i of items) if(i.url) URL.revokeObjectURL(i.url); items.length=0; update(); $('status').textContent='Đã xoá danh sách. Thêm SVG để bắt đầu.'; };
$('rerender').onclick = () => { try { const options=settings(); process([...items],options); } catch(e) {toast(e.message);} };
$('format').onchange = () => {
  const format = $('format').value;
  $('scale').disabled = $('limit').disabled = $('background').disabled = format === 'svg';
  $('formatHint').textContent = format === 'svg' ? 'SVG giữ đường nét sắc khi zoom lớn. Nền trong suốt; nút copy sẽ sao chép mã SVG.' : format === 'jpg' ? 'JPG luôn có nền trắng. Nút copy vẫn sao chép ảnh PNG.' : 'PNG là ảnh raster. Chọn SVG nếu bạn cần zoom lớn.';
  if (!items.length) return;
  const options = settings();
  const used = new Set();
  for (const item of items) {
    const stem = item.file.name.replace(/\.svg$/i,''); let name = `${stem}.${format}`, n = 2;
    while (used.has(name)) name = `${stem}_${n++}.${format}`;
    item.name = name; used.add(name);
  }
  process([...items], options);
};
// ZIP STORE avoids a library; PNG/JPG payloads are already compressed.
function crc32(bytes) { let crc=0xffffffff; for(const byte of bytes) { crc ^= byte; for(let n=0;n<8;n++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); } return (crc^0xffffffff)>>>0; }
function header(size) { const bytes=new Uint8Array(size); return {bytes,view:new DataView(bytes.buffer)}; }
async function makeZip(entries) {
  const parts=[], central=[]; let offset=0, centralSize=0;
  for(const item of entries) {
    const name=new TextEncoder().encode(item.name), data=new Uint8Array(await item.blob.arrayBuffer()), crc=crc32(data);
    const local=header(30); local.view.setUint32(0,0x04034b50,true); local.view.setUint16(4,20,true); local.view.setUint16(6,0x800,true); local.view.setUint32(14,crc,true); local.view.setUint32(18,data.length,true); local.view.setUint32(22,data.length,true); local.view.setUint16(26,name.length,true);
    parts.push(local.bytes,name,data);
    const c=header(46); c.view.setUint32(0,0x02014b50,true); c.view.setUint16(4,20,true); c.view.setUint16(6,20,true); c.view.setUint16(8,0x800,true); c.view.setUint32(16,crc,true); c.view.setUint32(20,data.length,true); c.view.setUint32(24,data.length,true); c.view.setUint16(28,name.length,true); c.view.setUint32(42,offset,true); central.push(c.bytes,name); centralSize+=46+name.length; offset+=30+name.length+data.length;
  }
  const end=header(22); end.view.setUint32(0,0x06054b50,true); end.view.setUint16(8,entries.length,true); end.view.setUint16(10,entries.length,true); end.view.setUint32(12,centralSize,true); end.view.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.bytes],{type:'application/zip'});
}
$('downloadAll').onclick = async () => { $('downloadAll').disabled=true; try { const entries=items.filter(i=>i.blob); if(entries.length>65535) throw Error('Mỗi ZIP hỗ trợ tối đa 65535 file.'); download(await makeZip(entries),'SVG-Studio-exports.zip'); toast(`Đã tạo ZIP chứa ${entries.length} file ${settings().format.toUpperCase()}.`); } catch(e) {toast(e.message);} finally {update();} };
$('scale').disabled = $('limit').disabled = $('background').disabled = $('format').value === 'svg';

// --- Orthogonal Polygon Red-Box & Numbered Callout Editor ---
const rbState = { item: null, doc: null, w: 1000, h: 800, boxes: [], selected: -1, selectedEdge: -1, zoom: 1, drag: null, drawMode: false, drawRect: null };
function clientToSvg(e) {
  const rect = $('rbStage').getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(rbState.w, (e.clientX - rect.left) / rbState.zoom)),
    y: Math.max(0, Math.min(rbState.h, (e.clientY - rect.top) / rbState.zoom))
  };
}
function snapCoord(val, pts, axis) {
  for (const p of pts) {
    if (Math.abs(p[axis] - val) < 6) return p[axis];
  }
  return val;
}
function rectToPts(x, y, w, h) {
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
}
function parsePolyPoints(str) {
  const nums = (str || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
  return pts.length >= 4 ? pts : null;
}
function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}
function simplifyPts(pts) {
  if (pts.length <= 4) return pts;
  let cur = pts.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
  let changed = true;
  while (changed && cur.length > 4) {
    changed = false;
    for (let i = 0; i < cur.length && cur.length > 4; i++) {
      const prev = cur[(i - 1 + cur.length) % cur.length];
      const p = cur[i];
      const next = cur[(i + 1) % cur.length];
      const dup = Math.hypot(p.x - prev.x, p.y - prev.y) < 1.5;
      const colX = Math.abs(prev.x - p.x) < 1.5 && Math.abs(p.x - next.x) < 1.5;
      const colY = Math.abs(prev.y - p.y) < 1.5 && Math.abs(p.y - next.y) < 1.5;
      if (dup || colX || colY) { cur.splice(i, 1); changed = true; break; }
    }
  }
  return cur;
}
function polyBounds(pts) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
function badgeAnchor(pts) {
  const minY = Math.min(...pts.map(p => p.y));
  const topXs = pts.filter(p => Math.abs(p.y - minY) < 4).map(p => p.x);
  return { x: Math.min(...topXs), y: minY };
}
function getTagRect(b) {
  const bs = Math.max(12, Math.min(96, Number(b.tagSize) || 24));
  if (Number.isFinite(b.tagX) && Number.isFinite(b.tagY)) {
    return { x: b.tagX, y: b.tagY, size: bs };
  }
  const anchor = badgeAnchor(b.pts);
  return { x: Math.max(2, anchor.x - bs / 2), y: Math.max(2, anchor.y - bs / 2), size: bs };
}
function splitEdgeAtCursor(boxIdx, edgeIdx, svgPt, initialOffset = 28) {
  const b = rbState.boxes[boxIdx];
  if (!b || edgeIdx < 0 || edgeIdx >= b.pts.length) return -1;
  const n = b.pts.length, a = b.pts[edgeIdx], c = b.pts[(edgeIdx + 1) % n];
  const isH = Math.abs(a.y - c.y) <= Math.abs(a.x - c.x);
  const len = isH ? Math.abs(c.x - a.x) : Math.abs(c.y - a.y);
  if (len < 24) { toast('Cạnh quá ngắn để thêm điểm kéo.'); return -1; }
  let t = 0.5;
  if (svgPt) {
    t = isH ? (svgPt.x - a.x) / (c.x - a.x) : (svgPt.y - a.y) / (c.y - a.y);
    t = Math.max(0.15, Math.min(0.85, t));
  }
  const span = Math.min(0.22, Math.max(0.08, 36 / len));
  const t1 = Math.max(0.05, t - span), t2 = Math.min(0.95, t + span);
  const cw = signedArea(b.pts) > 0 ? 1 : -1;
  let nx = 0, ny = 0;
  if (isH) ny = (c.x >= a.x ? -1 : 1) * cw * initialOffset;
  else nx = (c.y >= a.y ? 1 : -1) * cw * initialOffset;
  const p1 = { x: a.x + (c.x - a.x) * t1, y: a.y + (c.y - a.y) * t1 };
  const p2 = { x: p1.x + nx, y: p1.y + ny };
  const p4 = { x: a.x + (c.x - a.x) * t2, y: a.y + (c.y - a.y) * t2 };
  const p3 = { x: p4.x + nx, y: p4.y + ny };
  b.pts.splice(edgeIdx + 1, 0, p1, p2, p3, p4);
  rbState.selectedEdge = edgeIdx + 2;
  return edgeIdx + 2;
}
function rbSetDrawMode(on) {
  rbState.drawMode = on;
  rbState.drawRect = null;
  $('rbStage').classList.toggle('drawing', on);
  $('rbAdd').textContent = on ? 'Đang khoanh vùng... (Huỷ)' : '+ Thêm khung đỏ';
  $('rbAdd').style.borderColor = on ? '#c62828' : '';
  $('rbAdd').style.color = on ? '#c62828' : '';
}
function rbSetZoom(z) {
  rbState.zoom = Math.max(0.2, Math.min(3, z));
  $('rbZoomLabel').textContent = Math.round(rbState.zoom * 100) + '%';
  $('rbStage').style.transform = `scale(${rbState.zoom})`;
}
$('rbZoomIn').onclick = () => rbSetZoom(rbState.zoom + 0.15);
$('rbZoomOut').onclick = () => rbSetZoom(rbState.zoom - 0.15);
$('rbFit').onclick = () => {
  const c = $('rbCanvas');
  rbSetZoom(Math.min(1, (c.clientWidth - 48) / rbState.w, (c.clientHeight - 48) / rbState.h));
};
$('rbCancel').onclick = () => { rbSetDrawMode(false); $('rbModal').hidden = true; rbState.item = null; };
$('rbAdd').onclick = () => { rbSetDrawMode(!rbState.drawMode); };
async function openRedBoxEditor(item) {
  try {
    item.source ??= await item.file.text();
    const doc = new DOMParser().parseFromString(item.source, 'image/svg+xml');
    const root = doc.documentElement;
    if (doc.querySelector('parsererror') || root.localName !== 'svg') return toast('Không thể đọc SVG.');
    rbState.boxes = [];
    for (const g of [...root.querySelectorAll('g[id^="changelog-highlight-"]')]) {
      const poly = g.querySelector('polygon');
      const rects = [...g.querySelectorAll('rect')];
      const txt = g.querySelector('text');
      const num = txt ? txt.textContent.trim() : String(rbState.boxes.length + 1);
      if (poly) {
        const pts = parsePolyPoints(poly.getAttribute('points'));
        if (pts) {
          const br = rects[0];
          rbState.boxes.push({
            num, pts,
            tagX: br ? parseFloat(br.getAttribute('x')) : null,
            tagY: br ? parseFloat(br.getAttribute('y')) : null,
            tagSize: br ? parseFloat(br.getAttribute('width') || 24) : 24
          });
        }
      } else if (rects.length) {
        const r = rects[0], br = rects[1];
        rbState.boxes.push({
          num,
          pts: rectToPts(parseFloat(r.getAttribute('x') || 50), parseFloat(r.getAttribute('y') || 50),
            parseFloat(r.getAttribute('width') || 200), parseFloat(r.getAttribute('height') || 150)),
          tagX: br ? parseFloat(br.getAttribute('x')) : null,
          tagY: br ? parseFloat(br.getAttribute('y')) : null,
          tagSize: br ? parseFloat(br.getAttribute('width') || 24) : 24
        });
      }
      g.remove();
    }
    const vb = (root.getAttribute('viewBox') || root.getAttribute('viewbox') || '').trim().split(/[\s,]+/).map(Number);
    rbState.w = parseFloat(root.getAttribute('width')) || (vb.length === 4 ? vb[2] : 1200);
    rbState.h = parseFloat(root.getAttribute('height')) || (vb.length === 4 ? vb[3] : 900);
    rbState.item = item; rbState.doc = doc;
    rbState.selected = rbState.boxes.length ? 0 : -1;
    rbState.selectedEdge = rbState.boxes.length ? 0 : -1;
    rbSetDrawMode(false);
    $('rbTitle').textContent = 'Chỉnh sửa khung đỏ — ' + item.file.name;
    $('rbStage').style.width = rbState.w + 'px';
    $('rbStage').style.height = rbState.h + 'px';
    $('rbModal').hidden = false;
    rbRenderStage(); rbRenderList();
    requestAnimationFrame(() => $('rbFit').click());
  } catch (e) { toast(e.message); }
}
function rbRenderStage() {
  const stage = $('rbStage'); stage.innerHTML = '';
  const base = document.importNode(rbState.doc.documentElement, true);
  base.setAttribute('width', rbState.w); base.setAttribute('height', rbState.h);
  stage.appendChild(base);
  const ns = 'http://www.w3.org/2000/svg';
  const ov = document.createElementNS(ns, 'svg');
  ov.setAttribute('class', 'rb-overlay'); ov.setAttribute('viewBox', `0 0 ${rbState.w} ${rbState.h}`);
  ov.onmousedown = e => {
    if (!rbState.drawMode) return;
    e.stopPropagation(); e.preventDefault();
    const p = clientToSvg(e);
    rbState.drawRect = { sx: p.x, sy: p.y, x: p.x, y: p.y, w: 0, h: 0 };
    rbRenderStage();
  };
  rbState.boxes.forEach((b, idx) => {
    const g = document.createElementNS(ns, 'g');
    const sel = idx === rbState.selected;
    const pStr = b.pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', pStr);
    poly.setAttribute('fill', 'rgba(198,40,40,0.03)');
    poly.setAttribute('stroke', '#C62828');
    poly.setAttribute('stroke-width', sel ? 3 : 2.5);
    poly.setAttribute('stroke-linejoin', 'miter');
    poly.setAttribute('class', 'rb-drag');
    poly.onmousedown = e => { if (!rbState.drawMode) rbStartDrag(e, idx, 'move', -1); };
    g.appendChild(poly);

    const tag = getTagRect(b), bs = tag.size, fs = Math.max(9, Math.round(bs * 0.58));
    const bx = tag.x, by = tag.y;
    const br = document.createElementNS(ns, 'rect');
    br.setAttribute('x', bx); br.setAttribute('y', by); br.setAttribute('width', bs); br.setAttribute('height', bs); br.setAttribute('rx', 4);
    br.setAttribute('fill', '#C62828'); br.setAttribute('stroke', '#FFFFFF'); br.setAttribute('stroke-width', 1.5);
    br.setAttribute('class', 'rb-drag'); br.onmousedown = e => { if (!rbState.drawMode) rbStartDrag(e, idx, 'tag', -1); };
    g.appendChild(br);
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', bx + bs / 2); t.setAttribute('y', by + bs / 2 + fs * 0.35);
    t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-family', 'sans-serif');
    t.setAttribute('font-size', String(fs)); t.setAttribute('font-weight', 'bold'); t.setAttribute('fill', '#FFFFFF');
    t.setAttribute('pointer-events', 'none'); t.textContent = b.num;
    g.appendChild(t);

    if (sel && !rbState.drawMode) {
      b.pts.forEach((p, ei) => {
        const q = b.pts[(ei + 1) % b.pts.length];
        const isH = Math.abs(p.y - q.y) <= Math.abs(p.x - q.x);
        if (ei === rbState.selectedEdge) {
          const hl = document.createElementNS(ns, 'line');
          hl.setAttribute('x1', p.x); hl.setAttribute('y1', p.y); hl.setAttribute('x2', q.x); hl.setAttribute('y2', q.y);
          hl.setAttribute('class', 'rb-edge-sel'); hl.setAttribute('pointer-events', 'none');
          g.appendChild(hl);
        }
        const hit = document.createElementNS(ns, 'line');
        hit.setAttribute('x1', p.x); hit.setAttribute('y1', p.y); hit.setAttribute('x2', q.x); hit.setAttribute('y2', q.y);
        hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', 16);
        hit.setAttribute('class', isH ? 'rb-edge-h' : 'rb-edge-v');
        const onEdgeDown = e => {
          if (e.ctrlKey) {
            e.stopPropagation(); e.preventDefault();
            const newEi = splitEdgeAtCursor(idx, ei, clientToSvg(e), 0);
            if (newEi >= 0) rbStartDrag(e, idx, isH ? 'edgeH' : 'edgeV', newEi);
          } else {
            rbStartDrag(e, idx, isH ? 'edgeH' : 'edgeV', ei);
          }
        };
        hit.onmousedown = onEdgeDown;
        g.appendChild(hit);

        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, hs = 9;
        const h = document.createElementNS(ns, 'rect');
        h.setAttribute('x', mx - hs / 2); h.setAttribute('y', my - hs / 2); h.setAttribute('width', hs); h.setAttribute('height', hs); h.setAttribute('rx', 2);
        h.setAttribute('class', 'rb-handle ' + (isH ? 'rb-edge-h' : 'rb-edge-v'));
        h.onmousedown = onEdgeDown;
        g.appendChild(h);
      });
    }
    ov.appendChild(g);
  });
  if (rbState.drawRect && rbState.drawRect.w > 2 && rbState.drawRect.h > 2) {
    const dr = document.createElementNS(ns, 'rect');
    dr.setAttribute('x', rbState.drawRect.x); dr.setAttribute('y', rbState.drawRect.y);
    dr.setAttribute('width', rbState.drawRect.w); dr.setAttribute('height', rbState.drawRect.h);
    dr.setAttribute('fill', 'rgba(198,40,40,0.08)'); dr.setAttribute('stroke', '#C62828');
    dr.setAttribute('stroke-width', 2.5); dr.setAttribute('stroke-dasharray', '6 4');
    ov.appendChild(dr);
  }
  stage.appendChild(ov);
}
function rbRenderList() {
  const list = $('rbList'); list.innerHTML = '';
  rbState.boxes.forEach((b, idx) => {
    const d = document.createElement('div'); d.className = 'rb-item' + (idx === rbState.selected ? ' active' : '');
    d.onclick = () => { rbState.selected = idx; rbState.selectedEdge = 0; rbRenderStage(); rbRenderList(); };
    const row = document.createElement('div'); row.className = 'rb-item-row';
    const lbl = document.createElement('span'); lbl.textContent = 'Tag:'; lbl.style.fontSize = '12px';
    const inp = document.createElement('input'); inp.type = 'text'; inp.value = b.num; inp.style.width = '44px';
    inp.onclick = e => e.stopPropagation();
    inp.oninput = () => { b.num = inp.value; rbRenderStage(); };
    const sz = document.createElement('input'); sz.type = 'number'; sz.min = '12'; sz.max = '96'; sz.value = String(b.tagSize || 24);
    sz.title = 'Kích thước tag (px)'; sz.style.width = '50px';
    sz.onclick = e => e.stopPropagation();
    sz.oninput = () => { b.tagSize = Math.max(12, Math.min(96, Number(sz.value) || 24)); rbRenderStage(); };
    const del = document.createElement('button'); del.type = 'button'; del.className = 'secondary'; del.textContent = 'Xóa';
    del.style.padding = '3px 8px'; del.style.fontSize = '11px'; del.style.color = '#c62828';
    del.onclick = e => {
      e.stopPropagation(); rbState.boxes.splice(idx, 1);
      rbState.selected = Math.min(rbState.selected, rbState.boxes.length - 1);
      rbState.selectedEdge = rbState.selected >= 0 ? 0 : -1;
      rbRenderStage(); rbRenderList();
    };
    row.append(lbl, inp, sz, del);
    const box = polyBounds(b.pts), tag = getTagRect(b), c = document.createElement('div'); c.className = 'rb-coords';
    c.textContent = `${b.pts.length} đỉnh · khung:${Math.round(box.w)}×${Math.round(box.h)} · tag:${Math.round(tag.x)},${Math.round(tag.y)} (${Math.round(tag.size)}px)`;
    d.append(row, c); list.appendChild(d);
  });
}
function rbStartDrag(e, idx, mode, edgeIdx) {
  e.stopPropagation(); e.preventDefault();
  const changed = rbState.selected !== idx || (edgeIdx >= 0 && rbState.selectedEdge !== edgeIdx);
  rbState.selected = idx;
  if (edgeIdx >= 0) rbState.selectedEdge = edgeIdx;
  const b = rbState.boxes[idx], curTag = getTagRect(b);
  rbState.drag = {
    idx, mode, edgeIdx, sx: e.clientX, sy: e.clientY,
    origPts: b.pts.map(p => ({ ...p })),
    origTagX: Number.isFinite(b.tagX) ? b.tagX : curTag.x,
    origTagY: Number.isFinite(b.tagY) ? b.tagY : curTag.y,
    hadCustomTag: Number.isFinite(b.tagX) && Number.isFinite(b.tagY)
  };
  if (changed) { rbRenderStage(); rbRenderList(); }
}
window.addEventListener('mousemove', e => {
  if (rbState.drawRect) {
    const p = clientToSvg(e), d = rbState.drawRect;
    d.x = Math.min(d.sx, p.x); d.y = Math.min(d.sy, p.y);
    d.w = Math.abs(p.x - d.sx); d.h = Math.abs(p.y - d.sy);
    rbRenderStage();
    return;
  }
  if (!rbState.drag) return;
  const dx = (e.clientX - rbState.drag.sx) / rbState.zoom, dy = (e.clientY - rbState.drag.sy) / rbState.zoom;
  const b = rbState.boxes[rbState.drag.idx], orig = rbState.drag.origPts, n = orig.length;
  if (rbState.drag.mode === 'tag') {
    b.tagX = Math.max(0, rbState.drag.origTagX + dx);
    b.tagY = Math.max(0, rbState.drag.origTagY + dy);
  } else if (rbState.drag.mode === 'move') {
    b.pts = orig.map(p => ({ x: Math.max(0, p.x + dx), y: Math.max(0, p.y + dy) }));
    if (rbState.drag.hadCustomTag) {
      b.tagX = Math.max(0, rbState.drag.origTagX + dx);
      b.tagY = Math.max(0, rbState.drag.origTagY + dy);
    }
  } else if (rbState.drag.mode === 'edgeH') {
    const i = rbState.drag.edgeIdx, j = (i + 1) % n;
    b.pts = orig.map(p => ({ ...p }));
    const ny = snapCoord(Math.max(0, orig[i].y + dy), orig, 'y');
    b.pts[i].y = ny; b.pts[j].y = ny;
  } else if (rbState.drag.mode === 'edgeV') {
    const i = rbState.drag.edgeIdx, j = (i + 1) % n;
    b.pts = orig.map(p => ({ ...p }));
    const nx = snapCoord(Math.max(0, orig[i].x + dx), orig, 'x');
    b.pts[i].x = nx; b.pts[j].x = nx;
  }
  rbRenderStage(); rbRenderList();
});
window.addEventListener('mouseup', () => {
  if (rbState.drawRect) {
    const d = rbState.drawRect;
    rbSetDrawMode(false);
    if (d.w >= 16 && d.h >= 16) {
      rbState.boxes.push({ num: String(rbState.boxes.length + 1), pts: rectToPts(d.x, d.y, d.w, d.h) });
      rbState.selected = rbState.boxes.length - 1; rbState.selectedEdge = 0;
    }
    rbRenderStage(); rbRenderList();
    return;
  }
  if (rbState.drag) {
    const b = rbState.boxes[rbState.drag.idx];
    if (b) b.pts = simplifyPts(b.pts);
    rbState.drag = null;
    rbRenderStage(); rbRenderList();
  }
});
$('rbApply').onclick = async () => {
  if (!rbState.item || !rbState.doc) return;
  const outDoc = rbState.doc.cloneNode(true), root = outDoc.documentElement, ns = 'http://www.w3.org/2000/svg';
  rbState.boxes.forEach((b, i) => {
    const g = outDoc.createElementNS(ns, 'g'); g.setAttribute('id', `changelog-highlight-${i + 1}`);
    const p = outDoc.createElementNS(ns, 'polygon');
    p.setAttribute('points', b.pts.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' '));
    p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#C62828');
    p.setAttribute('stroke-opacity', '1'); p.setAttribute('stroke-width', '2.5'); p.setAttribute('stroke-linejoin', 'miter');
    g.appendChild(p);
    const tag = getTagRect(b), bs = tag.size, fs = Math.max(9, Math.round(bs * 0.58));
    const bx = tag.x, by = tag.y;
    const br = outDoc.createElementNS(ns, 'rect');
    br.setAttribute('x', bx.toFixed(1)); br.setAttribute('y', by.toFixed(1)); br.setAttribute('width', bs); br.setAttribute('height', bs);
    br.setAttribute('rx', '4'); br.setAttribute('ry', '4');
    br.setAttribute('fill', '#C62828'); br.setAttribute('fill-opacity', '1');
    br.setAttribute('stroke', '#FFFFFF'); br.setAttribute('stroke-opacity', '1'); br.setAttribute('stroke-width', '1.5');
    g.appendChild(br);
    const t = outDoc.createElementNS(ns, 'text');
    t.setAttribute('x', (bx + bs / 2).toFixed(1)); t.setAttribute('y', (by + bs / 2 + fs * 0.35).toFixed(1));
    t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-family', 'sans-serif');
    t.setAttribute('font-size', String(fs)); t.setAttribute('font-weight', 'bold'); t.setAttribute('fill', '#FFFFFF'); t.setAttribute('fill-opacity', '1');
    t.textContent = b.num;
    g.appendChild(t);
    root.appendChild(g);
  });
  rbState.item.source = new XMLSerializer().serializeToString(outDoc);
  const targetItem = rbState.item, count = rbState.boxes.length;
  $('rbModal').hidden = true; rbState.item = null;
  await process([targetItem], settings());
  toast(`Đã cập nhật ${count} khung đỏ vào bản xuất.`);
};
