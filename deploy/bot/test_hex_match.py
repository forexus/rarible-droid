import unittest
import hex_match as h
from copy import deepcopy

class Rules(unittest.TestCase):
    def setUp(self):
        self.s=h.create(7654321)
    def clean(self):
        s=self.s
        s.update(stone=[0]*64,chain=[0]*64,ice=[0]*64,frost=[0]*64)
        s['board']=[{'c':(i//8*2+i%8)%5,'s':''} for i in range(64)]
        return s
    def test_initial_boards_stable_and_solvable(self):
        for level in range(1,65):
            self.s['level']=level;h.setup(self.s)
            self.assertFalse(h.runs(self.s));self.assertIsNotNone(h.hint(self.s))
    def test_invalid_swap_does_not_mutate(self):
        old=deepcopy(self.s)
        with self.assertRaises(ValueError):h.act(self.s,'swap',{'a':0,'b':63})
        self.assertEqual(old,self.s)
    def test_valid_swap_spends_one_move_and_counts_play_once(self):
        a,b=h.hint(self.s);s,frames,reward,played=h.act(self.s,'swap',{'a':a,'b':b})
        self.assertEqual(s['moves'],self.s['moves']-1);self.assertEqual(played,1)
        self.assertEqual(self.s['plays'],0);self.assertTrue(frames);self.assertGreater(s['score'],0)
        self.assertFalse(h.runs(s))
        if s['phase']=='playing':
            a,b=h.hint(s);s2,_,_,p=h.act(s,'swap',{'a':a,'b':b});self.assertEqual(p,0)
    def test_four_creates_stripe(self):
        s=self.clean()
        for i in range(4):s['board'][i]={'c':4,'s':''}
        s['board'][4]={'c':2,'s':''}
        f=[];h.resolve(s,f,[1]);self.assertTrue(any(g and g['s'] in ('h','v') for frame in f for g in frame['board']))
    def test_five_creates_prism(self):
        s=self.clean()
        for i in range(5):s['board'][i]={'c':4,'s':''}
        f=[];h.resolve(s,f,[2]);self.assertTrue(any(g and g['s']=='p' for frame in f for g in frame['board']))
    def test_l_shape_creates_glow(self):
        s=self.clean()
        for i in [0,1,2,8,16]:s['board'][i]={'c':4,'s':''}
        f=[];h.resolve(s,f,[0]);self.assertTrue(any(g and g['s']=='w' for frame in f for g in frame['board']))
    def test_stripe_clears_whole_row(self):
        s=self.clean();s['board'][9]['s']='h';f=[];h.blast(s,{9},f)
        self.assertTrue(set(range(8,16)).issubset(set(f[0]['cells'])))
    def test_glow_has_two_blasts(self):
        s=self.clean();s['board'][27]['s']='w';f=[];h.blast(s,{27},f)
        self.assertGreaterEqual(sum(x['kind']=='blast' for x in f),2)
    def test_prism_and_normal_clears_chosen_color(self):
        s=self.clean();s['board'][0]={'c':-1,'s':'p'};color=s['board'][1]['c'];targets={i for i,g in enumerate(s['board']) if g['c']==color};f=[];h.combine(s,0,1,f)
        self.assertTrue(targets.issubset(set(f[0]['cells'])))
    def test_double_prism_clears_board(self):
        s=self.clean();s['board'][0]=s['board'][1]={'c':-1,'s':'p'};f=[];h.combine(s,0,1,f)
        self.assertEqual(len(f[0]['cells']),64)
    def test_stripe_glow_three_rows_columns(self):
        s=self.clean();s['board'][26]['s']='h';s['board'][27]['s']='w';f=[];h.combine(s,26,27,f)
        self.assertGreater(len(f[0]['cells']),30)
    def test_locks_block_swaps_and_break_before_gem(self):
        for kind in ['chain','ice']:
            s=self.clean();s[kind][10]=1;g=deepcopy(s['board'][10]);self.assertFalse(h.legal(s,10,11));f=[];h.blast(s,{10},f)
            self.assertEqual(f[0][kind][10],0);self.assertEqual(f[0]['board'][10],g)
    def test_jelly_layers_are_cleared(self):
        s=self.clean();s['frost'][10]=1;f=[];h.blast(s,{10},f);self.assertEqual(s['progress']['frost'],1)
    def test_stones_break_from_adjacent_hit(self):
        s=self.clean();s['board'][11]=None;s['stone'][11]=2;h.blast(s,{10},[]);self.assertEqual(s['stone'][11],1);h.blast(s,{10},[]);self.assertEqual(s['stone'][11],0)
    def test_core_reaches_bottom(self):
        s=self.clean();s['board'][56]={'c':-1,'s':'d'};h.gravity(s);self.assertEqual(s['progress']['drops'],1)
    def test_stone_blocks_core_fall(self):
        s=self.clean();s['board'][0]={'c':-1,'s':'d'};s['board'][8]=None;s['stone'][8]=1;h.gravity(s);self.assertEqual(s['board'][0]['s'],'d')
    def test_boosters_consume_inventory(self):
        s,_,_,_=h.act(self.s,'hammer',{'cell':1});self.assertEqual(s['inventory']['hammer'],1)
        s,_,_,_=h.act(self.s,'shuffle');self.assertEqual(s['inventory']['shuffle'],0);self.assertFalse(h.runs(s))
    def test_extra_moves_once_per_level(self):
        s,_,_,_=h.act(self.s,'moves');self.assertEqual(s['moves'],self.s['moves']+5);self.assertEqual(s['inventory']['moves'],0)
        with self.assertRaises(ValueError):h.act(s,'moves')
        s['phase']='out';s,_,_,_=h.act(s,'retry',now=1000);self.assertEqual(s['level'],1);self.assertFalse(s['extra_used']);self.assertGreaterEqual(s['inventory']['moves'],1)
    def test_negative_booster_target_rejected(self):
        with self.assertRaises(ValueError):h.act(self.s,'hammer',{'cell':-1})
    def test_win_reward_and_next_not_repeatable(self):
        s=self.s;s['goals']={'frost':0,'orders':{},'drops':0};a,b=h.hint(s)
        s,_,pay,_=h.act(s,'swap',{'a':a,'b':b});self.assertEqual(pay,11);self.assertEqual(s['phase'],'won')
        with self.assertRaises(ValueError):h.act(s,'swap',{'a':a,'b':b})
        next_s,_,pay,_=h.act(s,'next');self.assertEqual(next_s['level'],2);self.assertEqual(pay,0);self.assertEqual(next_s['awarded'],11)
    def test_failed_level_costs_life_on_retry_not_page_reload(self):
        self.s.update(phase='out', score=13300, level=4);s,_,_,_=h.act(self.s,'state',now=1000);self.assertEqual(s['lives'],5);self.assertEqual(s['score'],13300);self.assertEqual(s['level'],4)
        s,_,_,_=h.act(s,'retry',now=1000);self.assertEqual(s['lives'],4);self.assertEqual(s['refillAt'],2800);self.assertEqual(s['score'],0);self.assertEqual(s['level'],1)
    def test_reload_starts_a_new_level_one(self):
        self.s.update(level=4, score=13300, phase='playing')
        s,frames,_,_=h.act(self.s,'new',now=1000)
        self.assertEqual(s['level'],1);self.assertEqual(s['score'],0);self.assertEqual(s['phase'],'playing');self.assertEqual(s['lives'],5);self.assertTrue(frames)
        self.s.update(level=4, lives=0, phase='waiting', refillAt=5000)
        s,_,_,_=h.act(self.s,'new',now=1000);self.assertEqual(s['phase'],'waiting');self.assertEqual(s['lives'],0);self.assertEqual(s['level'],1)
    def test_refill_half_hour_and_cap(self):
        self.s.update(lives=1,refillAt=1000);h.refill_lives(self.s,1000);self.assertEqual(self.s['lives'],2);self.assertEqual(self.s['refillAt'],2800)
        h.refill_lives(self.s,100000);self.assertEqual(self.s['lives'],5);self.assertEqual(self.s['refillAt'],0)
    def test_zero_lives_blocks_retry_until_refill(self):
        self.s.update(lives=1,phase='out',refillAt=2000);s,_,_,_=h.act(self.s,'retry',now=1000);self.assertEqual(s['phase'],'waiting')
        s,_,_,_=h.act(s,'retry',now=1500);self.assertEqual(s['phase'],'waiting')
        s,_,_,_=h.act(s,'retry',now=2000);self.assertEqual(s['phase'],'playing');self.assertEqual(s['lives'],1)
    def test_engine_long_session_stays_valid(self):
        s=self.s
        for turn in range(240):
            if s['phase']=='won':s,_,_,_=h.act(s,'next')
            elif s['phase']=='out':s,_,_,_=h.act(s,'retry',now=turn*1800)
            elif s['phase']=='waiting':s,_,_,_=h.act(s,'retry',now=turn*1800)
            else:
                a,b=h.hint(s);s,_,_,_=h.act(s,'swap',{'a':a,'b':b})
                self.assertFalse(h.runs(s));self.assertIsNotNone(h.hint(s))
                self.assertTrue(all(g or s['stone'][i] for i,g in enumerate(s['board'])))

if __name__=='__main__':unittest.main()
