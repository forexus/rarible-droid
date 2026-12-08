import base64
b=lambda f,m:'data:%s;base64,'%m+base64.b64encode(open(f,'rb').read()).decode()
js=''.join(open('src/%s.js'%n).read()+'\n' for n in ['engine','audio','rules','render','render3d','ui'])
html=open('src/template.html').read().replace('__JS__',js).replace('__MARK__',b('mark.png','image/png')).replace('__WORD__',b('word.webp','image/webp'))
open('index.html','w').write(html); print(len(html))
