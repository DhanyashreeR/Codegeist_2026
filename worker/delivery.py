"""Download previously authorized Archive Vault snapshots. No Jira token or listening socket."""
import base64
import hashlib
import io
import json
import logging
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import urllib.request
import zipfile
from logging.handlers import RotatingFileHandler

LIMIT=12*1024*1024
SAFE=r'(?:manifest\.json|[A-Z][A-Z0-9_]*-\d+/(?:issue\.json|attachments/\d+-[A-Za-z0-9._-]+))'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def save(root, job, data):
    if not root.is_dir() or root.is_symlink() or root.is_junction():
        raise ValueError("Folder unavailable or redirected")
    if not re.fullmatch(r'[a-f0-9-]{36}',job['id']) or sha(data)!=job['hash'] or len(data)>LIMIT:
        raise ValueError("Invalid archive identity or SHA-256")
    final=root/('Run-'+job['id'])
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        rows=archive.infolist()
        if len(rows)>5000 or sum(r.file_size for r in rows)>LIMIT:
            raise ValueError("Archive too large")
        files={'ArchiveVault.zip':data}
        for row in rows:
            name=row.filename
            if not re.fullmatch(SAFE,name) or name.endswith('.') or name in files or row.is_dir():
                raise ValueError("Invalid file path")
            files[name]=archive.read(row)
        manifest=json.loads(files['manifest.json'])
        if sum('/attachments/' in n for n in files)!=manifest['attachmentsDownloaded']:
            raise ValueError("Attachment count mismatch")
        for issue in manifest['issues']:
            if issue['issueKey']+'/issue.json' not in files:
                raise ValueError("Missing issue")
        with tempfile.TemporaryDirectory(dir=root,prefix='.partial-') as tmp:
            stage=Path(tmp)/'files'
            already=final.exists()
            if already and (not final.is_dir() or final.is_symlink() or final.is_junction()):
                raise ValueError('Unsafe existing folder')
            for name,content in files.items():
                path=(final if already else stage)/name
                if not already:
                    path.parent.mkdir(parents=True,exist_ok=True)
                    with path.open('xb') as f:
                        f.write(content)
                    if os.name=='nt' and (name.endswith('.zip') or '/attachments/' in name):
                        with open(str(path)+':Zone.Identifier','w') as stream:
                            stream.write('[ZoneTransfer]\nZoneId=3\n')
                if path.is_symlink() or path.resolve()!=path.absolute() or path.stat().st_size!=len(content) or sha(path.read_bytes())!=sha(content):
                    raise ValueError('Destination verification failed')
            if not already:
                stage.rename(final)
    return len(manifest['issues']),manifest['attachmentsDownloaded']

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

def main():
    config=json.loads(sys.stdin.readline())
    folder=Path(config['folder'])
    if not re.fullmatch(r'https://[a-f0-9-]+\.webtrigger\.atlassian\.app/\S+',config['url']):
        raise ValueError('Invalid delivery endpoint')
    handler=RotatingFileHandler(Path(os.environ['LOCALAPPDATA'])/'ArchiveVault'/'delivery.log',maxBytes=300000,backupCount=2)
    logging.basicConfig(level=logging.INFO,handlers=[handler,logging.StreamHandler()],format='%(asctime)s %(message)s')
    opener=urllib.request.build_opener(NoRedirect)
    def call(**payload):
        req=urllib.request.Request(config['url'],json.dumps(payload).encode(),headers={'Content-Type':'application/json','Authorization':'Bearer '+config['secret']})
        with opener.open(req,timeout=32) as response:
            return json.load(response)
    once='--once' in sys.argv
    while True:
        try:
            cursor=None
            for _ in range(100):
                page=call(op='list',cursor=cursor)
                for job in page['jobs']:
                    receipt=dict(op='receipt',id=job['id'],hash=job['hash'])
                    try:
                        if not 1<=job['count']<=85:
                            raise ValueError('Bad chunk count')
                        data=b''.join(base64.b64decode(call(op='chunk',id=job['id'],index=i)['data'],validate=True) for i in range(job['count']))
                        counts=save(folder,job,data)
                    except Exception as exc:
                        logging.error('Transfer failed %s %s %s',job['id'],type(exc).__name__,getattr(exc,'code',''))
                        call(**receipt,delivered=False)
                        if once:return 1
                        continue
                    call(**receipt,delivered=True)
                    logging.info('Verified %s issues=%d attachments=%d',job['id'],*counts)
                cursor=page.get('cursor')
                if not cursor:break
            if once:return 0
        except Exception as exc:
            logging.error('Check failed %s %s',type(exc).__name__,getattr(exc,'code',''))
            if once:return 1
        time.sleep(60)

if __name__=='__main__':
    sys.exit(main())