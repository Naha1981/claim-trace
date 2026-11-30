import json,hashlib,re,os,time
os.environ['OMP_NUM_THREADS']='2'
from docling.document_converter import DocumentConverter,PdfFormatOption
from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions
from pathlib import Path
opts=PdfPipelineOptions(do_ocr=False,do_table_structure=False)
converter=DocumentConverter(format_options={InputFormat.PDF:PdfFormatOption(pipeline_options=opts)})
result=[];start=time.time()
for p in sorted(Path('samples').glob('*.pdf')):
 doc=converter.convert(p).document;fields=[]
 for item,level in doc.iterate_items():
  text=getattr(item,'text','')
  if ':' not in text:continue
  labels=['Policy reference','Insured reference','Beneficiary reference','Benefit amount ZAR','Inception date','Claim reference','Requested amount ZAR','Claim date','Bank reference','Paid amount ZAR','Payment date','Payment reference']
  pattern=r'('+'|'.join(re.escape(k) for k in labels)+r'):\s*(.*?)(?=\s+(?:'+'|'.join(re.escape(k) for k in labels)+r'):\s*|$)'
  prov=getattr(item,'prov',[]);src=prov[0] if prov else None
  for match in re.finditer(pattern,text):
   fields.append(dict(label=match.group(1),value=match.group(2).strip(),page=src.page_no if src else None,bbox=src.bbox.model_dump(mode='json') if src else None,provenance_scope='text block'))
 result.append(dict(name=p.name,sha256=hashlib.sha256(p.read_bytes()).hexdigest(),fields=fields,markdown=doc.export_to_markdown(),engine='Docling',status='unreviewed'))
 Path('results/'+p.stem+'.docling.json').write_text(doc.model_dump_json())
Path('results/pack.json').write_text(json.dumps(dict(documents=result,elapsed_seconds=round(time.time()-start,2)),indent=2))
print('COMPLETE',len(result),'documents',round(time.time()-start,2),'seconds')
