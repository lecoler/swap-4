import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spotRatio,scientific,flapPrice} from '../scripts/lib/launchpad-prices.mjs';

test('spot price reverses both currency order and token decimals',()=>{
 const p=spotRatio(1n<<96n,true,18,6),q=spotRatio(1n<<96n,false,6,18);
 assert.equal(p.n/p.d,10n**12n);
 assert.equal(p.n*q.n,p.d*q.d);
});
test('scientific output preserves prices smaller than one wei of USD',()=>{
 assert.deepEqual(scientific({n:3n,d:10n**24n}),{mantissa:300000000000000000n,exponent10:-41});
 assert.deepEqual(scientific({n:2695n,d:1n}),{mantissa:269500000000000000n,exponent10:-14});
});
test('Flap marginal price uses the normalized curve units, not reserve decimals',()=>{
 const wad=10n**18n;
 assert.equal(flapPrice({h:0n,circulatingSupply:0n,k:10n**27n}),10n**9n);
 // Doubling sold fraction's effect: halve the remaining virtual supply => 4x price.
 assert.equal(flapPrice({h:0n,circulatingSupply:500000000n*wad,k:10n**27n}),4n*10n**9n);
});
