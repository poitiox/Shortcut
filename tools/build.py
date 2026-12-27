"""离线构建深圳大学周边地图，使用 Python 3.10+ 标准库。"""
import sqlite3,sys
from pathlib import Path
import urllib.request as u,concurrent.futures,time,gzip
out=Path('.build')
out.mkdir(exist_ok=True)

def get(pair):
 i,j=pair
 name=out/f'{i}{j}.osm'
 if name.exists():return
 x,y=113.900+i*.020,22.510+j*.024
 url=f'https://api.openstreetmap.org/api/0.6/map?bbox={x:.3f},{y:.3f},{x+.020:.3f},{y+.024:.3f}'
 try:
  req=u.Request(url,headers={'User-Agent':'ShortcutCampusCourse/0.3','Accept-Encoding':'gzip'})
  with u.urlopen(req,timeout=70) as f:b=f.read()
  if b[:2]==b'\x1f\x8b':b=gzip.decompress(b)
  if b'</osm>' in b[-100:]:name.write_bytes(b)
  print(name,len(b),flush=True)
 except Exception as e:print(name,e,flush=True)
 time.sleep(2)

if '--fetch' in sys.argv:
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  list(pool.map(get,[(i,j) for i in range(4) for j in range(2)]))
if len(list(out.glob('*.osm')))!=8:raise SystemExit('请先使用 --fetch 获取八个分区')
from pathlib import Path
import xml.etree.ElementTree as ET,collections,json,math
nodes,ways,relations={},{},{}
for file in sorted(Path('.build').glob('*.osm')):
 for e in ET.parse(file).getroot():
  t={v.get('k'):v.get('v') for v in e.findall('tag')}
  uid=int(e.get('id','0'))
  if e.tag=='node':
   x,y=float(e.get('lon')),float(e.get('lat'))
   nodes[uid]=(round((x-113.932)*102800+200,1),round(540-(y-22.53)*111000,1),t)
  elif e.tag=='way':ways[uid]=([int(v.get('ref')) for v in e.findall('nd')],t)
  elif e.tag=='relation' and t.get('route')=='subway':relations[uid]=(t,[(m.get('type'),int(m.get('ref')),m.get('role')) for m in e.findall('member')])
def name(t):return t.get('name:zh') or t.get('name','')

db=sqlite3.connect(':memory:')
db.executescript(Path('data/schema.sql').read_text(encoding='utf8'))
execute=db.execute
bounds=(-3089,-2568,5134,2759)
def inside(p):return bounds[0]<p[0]<bounds[2] and bounds[1]<p[1]<bounds[3]
def compact(o):return json.dumps(o,ensure_ascii=False,separators=(',',':'))
def height(t):
 try:return min(500,max(0,float(t.get('height','').split('m')[0] or float(t.get('building:levels',0))*3.2)))
 except ValueError:return 0
points={}
def vertex(uid):
 if uid not in points:
  idx=len(points);points[uid]=idx
  execute('insert into node values(?,?,?,?)',(idx,uid,*nodes[uid][:2]))
 return points[uid]
def place(t,p):
 n=name(t)
 if not inside(p) or not n or len(n)>22 or any(c in n for c in '<>&'):return
 k=t.get('amenity')
 cat='food' if k in ['restaurant','fast_food','cafe','food_court'] else 'tree' if t.get('leisure')=='park' else 'uni' if k in ['library','university','school'] else 'pin' if t.get('shop')=='mall' or t.get('tourism')=='attraction' else None
 if cat:execute('insert into place values(NULL,?,?,?,?,?)',(n,*p,cat,'开放地图 · 信息待核实'))
def allowed(t):
 k=t.get('highway')
 if t.get('foot',t.get('access')) in ['no','private','customers','use_sidepath'] or t.get('indoor')=='yes':return False
 if k in ['motorway','trunk','motorway_link','trunk_link','busway','construction','proposed']:return False
 return k in ['footway','path','pedestrian','steps','living_street','service','residential','unclassified','track','tertiary','secondary','primary'] or t.get('foot') in ['yes','designated']
def blocked(t):
 return t.get('foot',t.get('access')) in ['private','no'] or t.get('barrier') in ['wall','fence','retaining_wall']
for uid,(refs,t) in ways.items():
 coords=[nodes[a][:2] for a in refs]
 if not coords or not any(map(inside,coords)):continue
 place(t,[round(sum(v)/len(v),1) for v in zip(*coords)])
 k=t.get('highway')
 if k and allowed(t) and t.get('area')!='yes':
  for a,b in zip(refs,refs[1:]):
   if not inside(nodes[a]) or not inside(nodes[b]) or blocked(nodes[a][2]) or blocked(nodes[b][2]) or nodes[a][:2]==nodes[b][:2]:continue
   execute('insert into road values(NULL,?,?,?,?,?)',(uid,vertex(a),vertex(b),name(t) or ('台阶' if k=='steps' else ''),int(t.get('covered')=='yes' or t.get('tunnel')=='yes')))
 kind=None
 if t.get('building'):kind='楼'
 elif k and k not in ['construction','proposed']:kind='径' if k in ['path','footway','pedestrian','steps','cycleway'] else '路' if k in ['primary','secondary','motorway','trunk','tertiary'] else '街'
 elif t.get('natural')=='water' or t.get('water'):kind='水'
 elif t.get('leisure') in ['park','garden','pitch'] or t.get('landuse') in ['forest','grass'] or t.get('natural') in ['wood','scrub']:kind='绿'
 elif t.get('amenity')=='university':kind='校'
 if kind:execute('insert into feature values(?,?,?,?)',(uid,kind,compact(coords),height(t)))
for x,y,t in nodes.values():place(t,[x,y])
# 将商铺地址定位到公开建筑轮廓，避免把楼中心当成门店入口。
venues=[
 (522138042,'穆蘭手工牛肉面','软件产业基地2A · 1004铺','面食 木兰'),
 (522138042,'一碗牛腩饭','软件产业基地2A · 1013铺','简餐'),
 (522138045,'JPG Coffee','软件产业基地3栋 · 04铺','咖啡'),
 (522138045,'SOMETHING FOR','软件产业基地3栋 · 101铺','咖啡 甜品'),
 (522138040,'瑞幸咖啡','软件产业基地4A · 一层大堂','咖啡'),
 (522138040,'Manner Coffee','软件产业基地4A · 33铺','咖啡'),
 (533466817,'山霓 Sunny Tea Break','软件产业基地4B · 一层','下午茶'),
 (533466818,'悠山会馆','软件产业基地4C','私房菜'),
 (533466808,'M Stand','软件产业基地5E · 28铺','咖啡'),
 (533466822,'潮发潮汕牛肉店','软件产业基地1栋 · 131铺','火锅'),
 (533466826,'嘉旺','软件产业基地1C · 47–48铺','简餐'),
 (737149481,'瑞幸咖啡','深圳湾创业投资大厦 · 102-4铺','咖啡'),
 (737149481,'农耕记','深圳湾创业投资大厦 · 101铺','湘菜'),
 (522138049,'鲍乐食府','A8音乐大厦 · 四层','粤菜'),
]
def add_places():
 shops={'convenience':'便利店','supermarket':'超市','greengrocer':'生鲜水果','bakery':'面包烘焙','deli':'熟食','dairy':'乳品','nuts':'零食','hairdresser':'理发','books':'书店','stationery':'文具店','optician':'眼镜店','chemist':'日化店','department_store':'百货','variety_store':'杂货店','electronics':'电子产品','mobile_phone':'手机店','clothes':'服装店','sports':'运动用品','cosmetics':'美妆店','shoes':'鞋店','bicycle':'自行车店','computer':'电脑店','kiosk':'报刊亭'}
 services={'pharmacy':'药房 药店','bank':'银行','post_office':'邮局','parcel_locker':'快递柜','cinema':'电影院','marketplace':'市场','bar':'酒吧','pub':'酒吧'}
 # 用附近的具名道路区分同名分店，避免把路边参考点写成门牌地址。
 streets=[(n,pts[a],pts[b]) for n,a,b in execute("select name,a,b from road where name not in ('','台阶')")]
 def nearby(p):
  x,y=p
  best,label=100,''
  for n,(u,v),(a,b) in streets:
   if not (min(u,a)-best<x<max(u,a)+best and min(v,b)-best<y<max(v,b)+best):continue
   dx,dy=a-u,b-v
   frac=max(0,min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)))
   d=math.hypot(x-u-frac*dx,y-v-frac*dy)
   if d<best:best,label=d,n+'附近 · '
  return label
 added=[]
 def insert(n,p,cat,desc):
  if n and inside(p) and len(n)<=32 and not any(c in n for c in '<>&'):
   if any(title==n and math.dist(q,p)<20 for title,q in added):return
   if math.dist(pts[closest(p)],p)>=120:return
   added.append((n,p))
   execute('insert into place values(NULL,?,?,?,?,?)',(n,*p,cat,desc))
 def business(t,p):
  if t.get('access')=='private' or t.get('disused')=='yes':return
  label=shops.get(t.get('shop')) or services.get(t.get('amenity'))
  if not label:return
  kind='food' if label in ('面包烘焙','熟食','酒吧','乳品','零食') else 'shop'
  insert(name(t),p,kind,label+' · '+nearby(p)+'开放地图 · 营业待核实')
 for x,y,t in nodes.values():
  business(t,(x,y))
 for refs,t in ways.values():
  if t.get('shop') in shops or t.get('amenity') in services:
   business(t,center_of(refs))
 for uid,title,address,tag in venues:
  if uid not in ways:continue
  insert(title,center_of(ways[uid][0]),'food',tag+' · '+address+' · 楼栋近似位置，营业待核实')
def center_of(refs):
 coords=[nodes[a][:2] for a in refs]
 if len(coords)>1 and coords[0]==coords[-1]:coords.pop()
 return tuple(round(sum(axis)/len(axis),1) for axis in zip(*coords))

# 每条线选一个完整普通车方向，先检查站序，防止把窗口外的车站压成直达边。
stations=collections.defaultdict(list)
for rid in [2287554,2752374,9699771,6450277,14944727,18470804]:
 t,members=relations[rid]
 stops=[u for k,u,r in members if k=='node' and r=='stop']
 valid=[i for i,u in enumerate(stops) if u in nodes and inside(nodes[u])]
 assert valid==list(range(min(valid),max(valid)+1))
 rail=collections.defaultdict(list)
 for kind,u,role in members:
  if kind!='way' or u not in ways or ways[u][1].get('railway')!='subway':continue
  chain=ways[u][0]
  for a,b in zip(chain,chain[1:]):rail[a].append(b);rail[b].append(a)
 for seq,i in enumerate(valid):
  x,y,tags=nodes[stops[i]];n=name(tags)
  execute('insert or ignore into station values(?,?,?)',(n,x,y))
  execute('insert into stop values(?,?,?,?,?,?)',(t['ref'],seq,n,x,y,stops[i]))
  stations[n].append((x,y))
  if seq:
   # 同一线路的普通车轨道构成连续链。断链时终止导出，避免意外跨站。
   source,target=stops[i-1],stops[i]
   queue=collections.deque([source]);prev={source:None}
   while queue and target not in prev:
    a=queue.popleft()
    for b in rail[a]:
     if b not in prev:prev[b]=a;queue.append(b)
   assert target in prev,(rid,n)
   path=[]
   while target is not None:
    path.append(nodes[target][:2]);target=prev[target]
   execute('insert into track values(?,?,?)',(t['ref'],seq,compact(path[::-1])))
# 只连接可步行的大连通分量，防止站点吸附到孤立的室内小路。
adj=collections.defaultdict(list)
for a,b in execute('select a,b from road'):
 adj[a].append(b);adj[b].append(a)
seen=set();main=set()
for v in adj:
 if v in seen:continue
 group={v};q=[v]
 while q:
  for b in adj[q.pop()]:
   if b not in group:q.append(b);group.add(b)
 seen.update(group)
 if len(group)>len(main):main=group
pts=[(x,y) for x,y in execute('select x,y from node order by id')]
def closest(p):return min(main,key=lambda i:math.dist(pts[i],p))
add_places()
for x,y,t in nodes.values():
 if t.get('railway')!='subway_entrance' or not inside((x,y)) or blocked(t):continue
 d,n=min((math.dist(v,(x,y)),n) for n,vs in stations.items() for v in vs)
 if d>260:continue
 i=closest((x,y))
 if math.dist(pts[i],(x,y))<85:execute('insert or ignore into entrance values(?,?,?)',(n,i,t.get('ref','')))
lines=collections.defaultdict(list)
for line,n,x,y,shape in execute('select line,station,x,y,shape from stop left join track using(line,seq) order by line,seq'):
 entries=list(execute('select node,ref from entrance where station=? order by node',(n,)))
 if not entries:
  i=closest((x,y));assert math.dist((x,y),pts[i])<280,(n,pts[i])
  execute('insert into entrance values(?,?,?)',(n,i,'近似'))
  entries=[(i,'近似')];print('近似站口',n)
 lines[line].append([n,x,y,[a for a,b in entries],[b for a,b in entries],json.loads(shape) if shape else []])
print('步行节点',len(pts),'主分量',len(main),'站点',len(stations))
print('致腾楼与研究院接入',[(pts[closest(p)],math.dist(pts[closest(p)],p)) for p in [(202,653),(825,356)]])
assert list(execute('pragma integrity_check'))==[('ok',)] and not list(execute('pragma foreign_key_check'))
data=dict(bounds=bounds,nodes=pts,roads=list(execute('select a,b,name,covered from road order by id')),lines=lines,
 places=list(execute('select name,x,y,category,description from place order by id')),
 ways=[[k,json.loads(a),h] for k,a,h in execute('select kind,shape,height from feature order by osm_id')])
db.commit()
with sqlite3.connect('data/shortcut.sqlite') as dest:db.backup(dest)
print(len(data['roads']),len(data['places']),len(data['ways']))
Path('data/map.js').write_text('const atlas='+compact(data)+';\nif(typeof module!=="undefined")module.exports=atlas;\n',encoding='utf8')
