"""Authoritative Hex & Match rules. Pure Python; no network or Discord imports."""
from __future__ import annotations
from copy import deepcopy
from collections import Counter
import time

N = 8
GAME = 'hex-match'
SPECIALS = {'h', 'v', 'w', 'p'}

def rand(s, n):
    s['rng'] = (1664525 * s['rng'] + 1013904223) & 0xffffffff
    return (s['rng'] >> 8) % n

def adjacent(a, b):
    return 0 <= a < 64 and 0 <= b < 64 and abs(a//8-b//8)+abs(a%8-b%8) == 1

def neighbors(i):
    return [j for j in (i-8, i+8, i-1, i+1) if adjacent(i, j)]

def gem(s):
    return {'c': rand(s, min(6, 5 + s['level']//5)), 's': ''}

def runs(s):
    found = []
    for vertical in (False, True):
        for a in range(8):
            line = [b*8+a if vertical else a*8+b for b in range(8)]
            group = []
            for i in line + [-1]:
                v = s['board'][i] if i >= 0 else None
                color = v['c'] if v and v['s'] not in ('d', 'p') and not s['stone'][i] else -99
                previous = s['board'][group[-1]]['c'] if group else -100
                if color != previous or color < 0:
                    if len(group) >= 3:
                        found.append((group, 'v' if vertical else 'h'))
                    group = []
                if color >= 0:
                    group.append(i)
    return found

def legal(s, a, b):
    if not adjacent(a, b) or any(s['stone'][i] or s['chain'][i] or s['ice'][i] or not s['board'][i] for i in (a,b)):
        return False
    ga, gb = s['board'][a], s['board'][b]
    if ga['s'] == 'p' or gb['s'] == 'p' or (ga['s'] in SPECIALS and gb['s'] in SPECIALS):
        return True
    s['board'][a], s['board'][b] = gb, ga
    valid = any(a in group or b in group for group, _ in runs(s))
    s['board'][a], s['board'][b] = ga, gb
    return valid

def hint(s):
    for a in range(64):
        for b in (a+1, a+8):
            if legal(s, a, b):
                return [a, b]
    return None

def shuffle(s):
    positions = [i for i in range(64) if not s['stone'][i] and s['board'][i] and s['board'][i]['s'] != 'd']
    old = [deepcopy(s['board'][i]) for i in positions]
    for attempt in range(100):
        values = deepcopy(old)
        for j in range(len(values)-1, 0, -1):
            k = rand(s, j+1)
            values[j], values[k] = values[k], values[j]
        for i, v in zip(positions, values):
            s['board'][i] = v
        if not runs(s) and hint(s):
            return
    # Regenerate colors only; keep boosters, obstacles, special types and cores.
    for attempt in range(200):
        for i in positions:
            if s['board'][i]['s'] != 'p':
                s['board'][i]['c'] = rand(s, min(6, 5+s['level']//5))
            while any(i in g for g, _ in runs(s)):
                s['board'][i]['c'] = rand(s, min(6, 5+s['level']//5))
        if hint(s):
            return
    raise ValueError('The board could not be shuffled. Please retry.')

def setup(s):
    level = s['level']
    s.update(board=[None]*64, frost=[0]*64, chain=[0]*64, ice=[0]*64, stone=[0]*64,
             progress={'frost':0, 'orders':{}, 'drops':0}, moves=max(16, 27-level//3),
             phase='playing', turns=0, extra_used=False)
    mode = (level-1) % 4
    frost_count = min(28, 8+level*2) if mode in (0,3) else 0
    target_color = (level+1) % 5
    s['goals'] = {'frost':frost_count, 'orders':{str(target_color):12+min(25,level*2)} if mode in (1,3) else {}, 'drops':2 if mode==2 else 0}
    cells = list(range(64))
    for i in range(63,0,-1):
        k=rand(s,i+1); cells[i],cells[k]=cells[k],cells[i]
    for i in cells[:frost_count]: s['frost'][i]=1
    # Stone positions avoid the bottom row and the core inlet columns.
    stones = [i for i in cells if 8<=i<56 and i%8 not in (2,5)][:min(10,max(0,level-2))]
    for i in stones: s['stone'][i]=1+int(level>9)
    available=[i for i in cells if not s['stone'][i]]
    for i in available[:min(8,max(0,level-3))]: s['chain'][i]=1
    for i in available[12:12+min(8,max(0,level-5))]: s['ice'][i]=1
    for i in range(64):
        if s['stone'][i]: continue
        s['board'][i]=gem(s)
        while any(i in g for g,_ in runs(s)): s['board'][i]=gem(s)
    if s['goals']['drops']:
        for i in (2,5): s['board'][i]={'c':-1,'s':'d'};s['chain'][i]=s['ice'][i]=0
    if not hint(s): shuffle(s)
    if int(s.get('inventory', {}).get('moves') or 0) < 1:
        s.setdefault('inventory', {})['moves'] = 1

def create(seed=123456, now=None):
    s={'rng':seed&0xffffffff, 'level':1, 'score':0, 'lives':5, 'refillAt':0,
       'inventory':{'hammer':2,'shuffle':1,'moves':1,'erase':1}, 'plays':0,'clears':0,'total_turns':0,
       'last_action':'', 'awarded':0}
    setup(s)
    return s

def refill_lives(s, now=None):
    now=int(time.time() if now is None else now)
    if s['lives']<5 and not s['refillAt']: s['refillAt']=now+1800
    while s['lives']<5 and s['refillAt'] and now>=s['refillAt']:
        s['lives']+=1;s['refillAt']+=1800
    if s['lives']>=5:s['refillAt']=0
    return s

def area(i,radius=1):
    return {r*8+c for r in range(max(0,i//8-radius),min(8,i//8+radius+1)) for c in range(max(0,i%8-radius),min(8,i%8+radius+1))}

def snap(s, kind, cells=None, **kw):
    return {'kind':kind,'board':deepcopy(s['board']),'frost':s['frost'][:], 'chain':s['chain'][:],
            'ice':s['ice'][:],'stone':s['stone'][:],'cells':list(cells or []),**kw}

def gravity(s):
    # Separate column segments: gems cannot fall through an intact stone.
    for c in range(8):
        segment=[]
        for r in range(8):
            i=r*8+c
            if s['stone'][i]:
                fill_segment(s,segment);segment=[]
            else:segment.append(i)
        fill_segment(s,segment)
    for c in range(8):
        i=56+c
        if s['board'][i] and s['board'][i]['s']=='d' and not s['chain'][i] and not s['ice'][i]:
            s['board'][i]=None;s['progress']['drops']+=1;s['score']+=150
    for c in range(8):
        segment=[]
        for r in range(8):
            i=r*8+c
            if s['stone'][i]:fill_segment(s,segment);segment=[]
            else:segment.append(i)
        fill_segment(s,segment)

def fill_segment(s,indices):
    if not indices:return
    # Ice and chains pin their cells until broken, behaving as extra segment boundaries.
    anchored=[i for i in indices if s['chain'][i] or s['ice'][i]]
    if anchored:
        chunk=[]
        for i in indices:
            if i in anchored:fill_free(s,chunk);chunk=[]
            else:chunk.append(i)
        fill_free(s,chunk)
    else:fill_free(s,indices)

def fill_free(s,indices):
    values=[s['board'][i] for i in indices if s['board'][i]]
    values=[gem(s) for _ in range(len(indices)-len(values))]+values
    for i,v in zip(indices,values):s['board'][i]=v

def blast(s,initial,frames,protected=None, combo=1):
    visual_board=deepcopy(s['board'])
    queue=list(initial);hit=set();double=[];protected=protected or set()
    while queue:
        i=queue.pop()
        if i in hit or not 0<=i<64:continue
        hit.add(i)
        g=s['board'][i]
        if g and not s['chain'][i] and not s['ice'][i] and i not in protected:
            spec=g['s']
            if spec=='h':queue.extend(range(i//8*8,i//8*8+8))
            elif spec=='v':queue.extend(range(i%8,64,8))
            elif spec=='w':queue.extend(area(i));double.append(i)
            elif spec=='p':
                counts=Counter(v['c'] for v in s['board'] if v and v['c']>=0)
                color=counts.most_common(1)[0][0] if counts else 0
                queue.extend(j for j,v in enumerate(s['board']) if v and v['c']==color)
    damaged_stones={j for i in hit for j in neighbors(i) if s['stone'][j]}|{i for i in hit if s['stone'][i]}
    for i in damaged_stones:
        s['stone'][i]=max(0,s['stone'][i]-1)
        if not s['stone'][i]:s['board'][i]=None
    for i in hit:
        if s['frost'][i]:s['frost'][i]-=1;s['progress']['frost']+=1
        if i in protected:continue
        if s['ice'][i]:s['ice'][i]-=1;continue
        if s['chain'][i]:s['chain'][i]-=1;continue
        g=s['board'][i]
        if g and g['s']!='d':
            key=str(g['c']);s['progress']['orders'][key]=s['progress']['orders'].get(key,0)+1
            s['score']+=10*min(8,combo);s['board'][i]=None
    visual=snap(s,'blast',hit,combo=combo);visual['board']=visual_board;frames.append(visual)
    gravity(s);frames.append(snap(s,'fall',combo=combo))
    # Wrapped/glow gems explode a second time after the first gravity step.
    if double:
        blast(s,{j for i in double for j in area(i)},frames,combo=combo+1)

def resolve(s,frames,preferred=None):
    for cascade in range(1,41):
        groups=runs(s)
        if not groups:break
        combined=[]
        for cells,orientation in groups:
            touching=[g for g in combined if g['cells']&set(cells)]
            union=set(cells); parts=[(cells,orientation)]
            for g in touching:union|=g['cells'];parts+=g['parts'];combined.remove(g)
            combined.append({'cells':union,'parts':parts})
        hit=set();protected=set()
        for g in combined:
            cells=g['cells'];hit|=cells
            longest=max(g['parts'],key=lambda p:len(p[0]));orientations={p[1] for p in g['parts']}
            special='p' if len(longest[0])>=5 else 'w' if len(orientations)>1 and len(cells)>=5 else longest[1] if len(longest[0])==4 else ''
            options=[i for i in cells if s['board'][i] and not s['board'][i]['s'] and not s['chain'][i] and not s['ice'][i]]
            if special and options:
                anchor=next((i for i in (preferred or []) if i in options),sorted(options)[len(options)//2])
                s['board'][anchor]['s']=special
                if special=='p':s['board'][anchor]['c']=-1
                protected.add(anchor)
        blast(s,hit,frames,protected,combo=cascade)
    else:
        shuffle(s);frames.append(snap(s,'shuffle'))
    if not hint(s):shuffle(s);frames.append(snap(s,'shuffle'))

def won(s):
    g,p=s['goals'],s['progress']
    return p['frost']>=g['frost'] and p['drops']>=g['drops'] and all(p['orders'].get(c,0)>=n for c,n in g['orders'].items())

def combine(s,a,b,frames):
    ga,gb=s['board'][a],s['board'][b];sa,sb=ga['s'],gb['s']
    if sa=='p' or sb=='p':
        p,q=(a,b) if sa=='p' else (b,a);other=s['board'][q]
        if other['s']=='p':hit=set(range(64))
        else:
            hit={i for i,g in enumerate(s['board']) if g and g['c']==other['c']}|{p,q}
            if other['s'] in ('h','v','w'):
                for i in hit-{p}:
                    if s['board'][i] and s['board'][i]['s']!='d':s['board'][i]['s']=other['s'] if other['s']=='w' else ('h' if i%2 else 'v')
        s['board'][p]=None
        blast(s,hit,frames,combo=2)
    elif sa=='w' and sb=='w':
        s['board'][a]=s['board'][b]=None
        blast(s,area(b,2),frames,combo=2);blast(s,area(b,2),frames,combo=3)
    elif 'w' in (sa,sb):
        hit={i for i in range(64) if abs(i//8-b//8)<=1 or abs(i%8-b%8)<=1}
        blast(s,hit,frames,combo=2)
    else:
        blast(s,{i for i in range(64) if i//8==b//8 or i%8==b%8},frames,combo=2)

def ensure_move_charge(s):
    # A new board starts with one +5. Using it locks the booster until the next board.
    inv = s.setdefault('inventory', {'hammer': 2, 'shuffle': 1, 'moves': 1, 'erase': 1})
    if not s.get('extra_used') and int(inv.get('moves') or 0) < 1:
        inv['moves'] = 1

def act(old,action,payload=None,now=None):
    s=deepcopy(old);refill_lives(s,now);payload=payload or {};frames=[];reward=0;participation=0
    ensure_move_charge(s)
    if action=='state':return s,frames,0,0
    if action=='new':
        # A reload or a return to the page starts a new run. Lives stay, so a refresh cannot refill them.
        s['level']=1
        s['score']=0
        s['inventory']={'hammer':2,'shuffle':1,'moves':1,'erase':1}
        if int(s.get('lives') or 0)<=0:
            s['phase']='waiting'
            return s,frames,0,0
        setup(s)
        return s,[snap(s,'deal')],0,0
    if action=='next':
        if s['phase']!='won':raise ValueError('Finish this level first.')
        s['level']+=1;setup(s);return s,[snap(s,'deal')],0,0
    if action=='retry':
        if s['phase'] not in ('out','waiting'):raise ValueError('This level is still in play.')
        if s['phase']=='out':
            if s['lives']==5:s['refillAt']=int(time.time() if now is None else now)+1800
            s['lives']=max(0,s['lives']-1)
        s['score']=0
        s['level']=1
        if not s['lives']:s['phase']='waiting'
        else:setup(s)
        return s,[snap(s,'deal')],0,0
    if action=='moves':
        if s['phase'] not in ('playing','out') or s['extra_used'] or not s['inventory']['moves']:raise ValueError('No extra-move booster available.')
        s['inventory']['moves']-=1;s['moves']+=5;s['extra_used']=True;s['phase']='playing';return s,frames,0,0
    if s['phase']!='playing':raise ValueError('Start the next level or retry first.')
    if action=='swap':
        a,b=int(payload.get('a',-1)),int(payload.get('b',-1))
        if not legal(s,a,b):raise ValueError('Swap neighboring, unlocked crystals to make a match.')
        s['board'][a],s['board'][b]=s['board'][b],s['board'][a];s['moves']-=1
        frames.append(snap(s,'swap',[a,b]))
        ga,gb=s['board'][a],s['board'][b]
        if ga['s']=='p' or gb['s']=='p' or (ga['s'] in SPECIALS and gb['s'] in SPECIALS):combine(s,a,b,frames)
        resolve(s,frames,[b,a]);s['turns']+=1;s['total_turns']+=1
        if s['turns']==1:s['plays']+=1;participation=1
    elif action in ('hammer','erase'):
        i=int(payload.get('cell',-1))
        if not 0<=i<64 or not s['inventory'][action]:raise ValueError('No booster available.')
        if not s['board'][i] and not s['stone'][i]:raise ValueError('Choose a crystal or stone.')
        if action=='erase' and (not s['board'][i] or s['board'][i]['c']<0):raise ValueError('Choose a colored crystal.')
        hit={i} if action=='hammer' else {j for j,g in enumerate(s['board']) if g and g['c']==s['board'][i]['c']}
        s['inventory'][action]-=1;blast(s,hit,frames);resolve(s,frames)
    elif action=='shuffle':
        if not s['inventory']['shuffle']:raise ValueError('No shuffle booster available.')
        s['inventory']['shuffle']-=1;shuffle(s);frames.append(snap(s,'shuffle'))
    else:raise ValueError('Unknown action.')
    if won(s):
        s['phase']='won';s['clears']+=1;reward=10+min(15,s['level']);s['awarded']+=reward
        for name,div in [('hammer',2),('shuffle',3),('moves',4),('erase',5)]:
            if s['level']%div==0:s['inventory'][name]=min(9,s['inventory'][name]+1)
    elif s['moves']<=0:s['phase']='out'
    return s,frames,reward,participation

def public(s):
    return {k:deepcopy(v) for k,v in s.items() if k not in ('rng','last_action')}
