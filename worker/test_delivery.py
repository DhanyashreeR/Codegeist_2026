import unittest
import tempfile
from pathlib import Path
import io,zipfile,json
from delivery import sha,save

class DeliveryTests(unittest.TestCase):
    def bundle(self,name):
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,'w') as z:
            z.writestr('manifest.json',json.dumps({'issues':[{'issueKey':'TEST-1'}],'attachmentsDownloaded':1}))
            z.writestr('TEST-1/issue.json','{}')
            z.writestr(name,'demo')
        return buf.getvalue()
    def test_delivery(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            name='TEST-1/attachments/10-evidence.csv'
            data=self.bundle(name)
            job={'id':'a'*36,'hash':sha(data)}
            self.assertRaises(ValueError,save,root,job,data+b'x')
            for _ in range(2):self.assertEqual(save(root,job,data),(1,1))
            file=root/('Run-'+job['id'])/name
            file.write_text('edited')
            self.assertRaises(ValueError,save,root,job,data)
            self.assertEqual(file.read_text(),'edited')
    def test_unsafe(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ['../outside','C:/bad','TEST-1/attachments/2-..\\bad']:
                data=self.bundle(name)
                self.assertRaises(ValueError,save,Path(tmp),{'id':'a'*36,'hash':sha(data)},data)
if __name__=='__main__':unittest.main()