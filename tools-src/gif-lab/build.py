import hashlib,base64
lib=open('lib.js').read().strip(); core=open('core.js').read(); app=open('app.js').read()
js=lib+'\n'+core+'\n'+app
assert '</script' not in js.lower()
h="'sha256-"+base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()+"'"
s=open('page.html').read().replace('__HASH__',h).replace('__SCRIPT__',js)
open('index.html','w').write(s); print(h, len(s))
