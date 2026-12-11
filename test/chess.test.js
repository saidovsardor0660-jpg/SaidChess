import test from 'node:test';import assert from 'node:assert/strict';import {Chess} from 'chess.js';import {resultFor,timeLeft} from '../src/core.js';
test('fools mate',()=>{const c=new Chess();for(const m of ['f3','e5','g4','Qh4#'])c.move(m);assert.equal(resultFor(c),'b')});
test('illegal move blocked',()=>{const c=new Chess();assert.throws(()=>c.move({from:'e2',to:'e5'}))});
test('stalemate',()=>assert.equal(resultFor(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')),'draw'));
test('finished clock frozen',()=>assert.deepEqual(timeLeft({clock:{w:900,b:1000},turn:'w',at:0,result:'draw'},2000),{w:900,b:1000}));
test('each puzzle has a mate in one',()=>{for(const fen of ['7k/5Q2/6K1/8/8/8/8/8 w - - 0 1','6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1','7k/6pp/8/8/8/8/5QPP/6K1 w - - 0 1']){const c=new Chess(fen);assert.ok(c.moves().some(m=>m.endsWith('#')),fen)}});
