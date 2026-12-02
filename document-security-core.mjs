const MAX_FILE_BYTES=10*1024*1024;
const MAX_DOCUMENT_CHARACTERS=250000;

export function maskPrivate(text=''){
  return String(text)
    .replace(/\b\d{4}[\s-]?\d{2}[\s-]?\d{6}\b/g,'••••-••-••••••')
    .replace(/\b\d{6}[\s-]?\d{4}\b/g,'••••••-••••')
    .replace(/\b(?:IBAN\s*)?[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gi,'[bank account masked]');
}

export function cleanScannedOcr(text=''){
  return String(text).split(/\n/).filter(line=>{
    const value=line.trim();
    if(!value)return true;
    return !(/^(?:\d{1,2}:\d{2}|P[oó]stur|P[oó]sth[oó]lf|Sk[ií]rteini|Heilsa|Meira|Fj[aá]rs[yý]sla r[ií]kisins)$/i.test(value)||/P[oó]sth[oó]lf.*Sk[ií]rteini.*Heilsa.*Meira/i.test(value));
  }).join('\n');
}

export function decodeTextDocument(buffer){
  const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  if(bytes[0]===0xff&&bytes[1]===0xfe)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes.subarray(2));
  if(bytes[0]===0xfe&&bytes[1]===0xff)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes.subarray(2));
  if(bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(3));
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

export function stripBidiControls(text=''){
  return String(text)
    .replace(/[\u202a-\u202e\u2066-\u2069\u200b\u2060\ufeff]/gu,'')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,'');
}

export function limitDocumentText(text=''){
  const value=String(text);
  if(value.length>MAX_DOCUMENT_CHARACTERS)throw Error('The extracted document text is too large. Use a shorter statement or split it into smaller checks.');
  return value;
}

export function safeDownloadStem(name='',fallback='document-check'){
  const value=String(name).normalize('NFKC').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]+/gi,'-').replace(/-+/g,'-').replace(/^[-_]+|[-_]+$/g,'').slice(0,80);
  return value||fallback;
}

export async function validateDocumentFile(file){
  if(!file)return;
  if(file.size<1)throw Error('The selected file is empty.');
  if(file.size>MAX_FILE_BYTES)throw Error('File is larger than 10 MB.');
  const head=new Uint8Array(await file.slice(0,512).arrayBuffer());
  const name=String(file.name||'').toLowerCase(),type=String(file.type||'').toLowerCase();
  const extensionKind=name.endsWith('.pdf')?'pdf':/\.jpe?g$/.test(name)?'jpeg':name.endsWith('.png')?'png':/\.(txt|csv)$/.test(name)?'plain':null;
  const mimeKind=type==='application/pdf'?'pdf':type==='image/jpeg'?'jpeg':type==='image/png'?'png':type.startsWith('text/')?'plain':null;
  if(extensionKind&&mimeKind&&extensionKind!==mimeKind)throw Error('The file type does not match its filename extension.');
  const kind=extensionKind||mimeKind,pdf=kind==='pdf',jpeg=kind==='jpeg',png=kind==='png',plain=kind==='plain';
  if(pdf&&!(head[0]===0x25&&head[1]===0x50&&head[2]===0x44&&head[3]===0x46&&head[4]===0x2d))throw Error('The file is named as a PDF but does not contain a valid PDF signature.');
  if(jpeg&&!(head[0]===0xff&&head[1]===0xd8&&head[2]===0xff))throw Error('The file is named as a JPG but does not contain a valid JPEG signature.');
  if(png&&!(head[0]===0x89&&head[1]===0x50&&head[2]===0x4e&&head[3]===0x47&&head[4]===0x0d&&head[5]===0x0a&&head[6]===0x1a&&head[7]===0x0a))throw Error('The file is named as a PNG but does not contain a valid PNG signature.');
  if(plain&&head.includes(0)&&!((head[0]===0xff&&head[1]===0xfe)||(head[0]===0xfe&&head[1]===0xff)))throw Error('The text file contains binary data.');
  if(plain)try{decodeTextDocument(await file.arrayBuffer())}catch{throw Error('The text file is not valid UTF-8 or BOM-marked UTF-16 text.');}
  if(!kind)throw Error('Use a PDF, JPG, PNG, TXT or CSV document.');
}
