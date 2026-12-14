import io,re,warnings
from collections import OrderedDict
import cv2,numpy as np,pytesseract
from PIL import Image
Image.MAX_IMAGE_PIXELS=24000000
warnings.simplefilter('error',Image.DecompressionBombWarning)
cv2.setNumThreads(1)

def image_from(raw):
 im=Image.open(io.BytesIO(raw))
 if im.format not in ('JPEG','PNG','WEBP') or getattr(im,'n_frames',1)!=1:raise ValueError('Only static JPEG, PNG and WebP are supported.')
 if im.width*im.height>24000000 or max(im.size)>18000:raise ValueError('Image dimensions exceed the page limit.')
 fmt={'JPEG':'jpg','PNG':'png','WEBP':'webp'}[im.format];im.load()
 if im.mode in ('RGBA','LA') or 'transparency' in im.info:
  rgba=im.convert('RGBA');base=Image.new('RGB',rgba.size,'white');base.paste(rgba,mask=rgba.getchannel('A'));im=base
 else:im=im.convert('RGB')
 return im,fmt

def png(im):
 buf=io.BytesIO();im.save(buf,'PNG',compress_level=3);return buf.getvalue()

def detect_panels(im):
 w,h=im.size;thumb=im.copy();thumb.thumbnail((1050,1400));gray=np.asarray(thumb.convert('L'));H,W=gray.shape
 if min(H,W)<50:return []
 ink=(gray<190).astype(np.uint8)*255
 closed=cv2.morphologyEx(ink,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
 contours,_=cv2.findContours(closed,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE);candidates=[]
 for c in contours:
  x,y,b,d=cv2.boundingRect(c);area=b*d
  if not(.035*W*H<=area<=.92*W*H and b>.12*W and d>.09*H):continue
  if abs(cv2.contourArea(c))/area<.55:continue
  candidates.append((x,y,b,d))
 kept=[]
 for x,y,b,d in sorted(candidates,key=lambda r:-r[2]*r[3]):
  def covered(q):
   X,Y,B,D=q;return max(0,min(x+b,X+B)-max(x,X))*max(0,min(y+d,Y+D)-max(y,Y))/(b*d)
  if all(covered(q)<.62 for q in kept):kept.append((x,y,b,d))
 if len(kept)<2 or sum(b*d for x,y,b,d in kept)<.38*W*H:
  def split(x,y,b,d,depth):
   part=ink[y:y+d,x:x+b]
   if depth>4 or b<45 or d<45:return [(x,y,b,d)]
   options=[]
   for axis in (0,1):
    size=b if axis==0 else d;empty=part.mean(axis=axis)<2
    for run in re.finditer('1+',''.join('1' if v else '0' for v in empty)):
     a,z=run.span()
     if a<size*.16 or z>size*.84 or z-a<max(5,size*.01):continue
     options.append(((z-a)/size,axis,(a+z)//2))
   if not options:return [(x,y,b,d)]
   _,axis,cut=max(options)
   return split(x,y,cut,d,depth+1)+split(x+cut,y,b-cut,d,depth+1) if axis==0 else split(x,y,b,cut,depth+1)+split(x,y+cut,b,d-cut,depth+1)
  kept=split(0,0,W,H,0)
 if not 2<=len(kept)<=48:return []
 groups=[]
 for rect in sorted(kept,key=lambda r:(r[1],r[0])):
  x,y,b,d=rect
  for group in groups:
   if abs(y-group[0][1])<.34*min(d,group[0][3]):group.append(rect);break
  else:groups.append([rect])
 out=[]
 for row,group in enumerate(groups):
  for x,y,b,d in sorted(group,key=lambda r:r[0]):out.append({'id':len(out),'row':row,'box':[round(x*w/W),round(y*h/H),round((x+b)*w/W),round((y+d)*h/H)]})
 return out

def ocr(im,lang):
 small=im.copy();small.thumbnail((2600,3200));sx,sy=im.width/small.width,im.height/small.height
 data=pytesseract.image_to_data(small,lang=lang,config='--psm 3',timeout=75,output_type=pytesseract.Output.DICT)
 lines=OrderedDict();words=[]
 for i,raw in enumerate(data['text']):
  if not raw.strip():continue
  x,y,w,h=(int(data[k][i]) for k in ('left','top','width','height'))
  key=tuple(data[k][i] for k in ('block_num','par_num','line_num'))
  words.append({'t':raw,'confidence':float(data['conf'][i]),'box':[round(x*sx),round(y*sy),round((x+w)*sx),round((y+h)*sy)]})
  lines.setdefault(key,[]).append(raw)
  if len(words)>25000:raise ValueError('Page exceeds OCR word limit.')
 return [{'t':' '.join(v),'role':'p'} for v in lines.values()],words

def analyze(im,embedded,treatment,lang,force=False):
 notes=[];panels=[];words=[]
 try:
  if treatment!='text' or force:panels=detect_panels(im)
 except Exception:notes.append('Panel detection failed; original page retained.')
 comic=treatment=='comic' or (treatment=='auto' and len(panels)>1 and sum(len(b['t']) for b in embedded)<180)
 blocks=embedded[:]
 if not embedded or comic or force:
  try:
   found,words=ocr(im,lang)
   if not embedded:blocks=found
   if not words:notes.append('OCR found no readable words.')
  except Exception:notes.append('OCR did not finish. Original page retained; retry analysis if needed.')
 if not comic and not force:panels=[]
 for p in panels:p['words']=[]
 for word in words:
  x,y,X,Y=word['box'];cx,cy=(x+X)/2,(y+Y)/2
  matches=[p for p in panels if p['box'][0]<=cx<p['box'][2] and p['box'][1]<=cy<p['box'][3]]
  if matches:
   panel=min(matches,key=lambda p:(p['box'][2]-p['box'][0])*(p['box'][3]-p['box'][1]));word['panel']=panel['id'];panel['words'].append(word)
 for p in panels:
  ws=p.pop('words');p['text']=' '.join(w['t'] for w in ws);p['confidence']=round(sum(w['confidence'] for w in ws)/len(ws),1) if ws else None
 if (comic or force) and not panels:notes.append('No confident panel boundaries. Full page available.')
 return blocks,words,panels,' '.join(notes),comic