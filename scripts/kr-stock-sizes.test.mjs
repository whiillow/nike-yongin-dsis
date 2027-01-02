import test from 'node:test';
import assert from 'node:assert/strict';
import {krStockSizes, orderableFootwearSizes, StockDataError} from './kr-stock-sizes.mjs';

function product(...rows) {
  return {
    merchProduct: {styleColor: 'CJ9179-200', status: 'ACTIVE', channels: ['Nike.com']},
    skus: rows.map(([localizedSize, code], i) => ({
      id: String(i), countrySpecifications: [{country: 'KR', localizedSize}], gtin: '00' + code
    })),
    availableSkus: rows.map(([, , level], i) => ({
      id: String(i), available: level !== 'OOS', level
    })).reverse()
  };
}

const sold = ['240', '193152246843', 'OOS'];
const available = ['240', '193152246850', 'HIGH'];
const next = ['245', '193152246867', 'LOW'];

test('CJ9179-200 keeps the orderable 240 mm barcode in either feed order', () => {
  for (const row of [product(sold, next, available), product(available, next, sold)]) {
    assert.deepEqual(krStockSizes(row), [
      {label: '240', upc: available[1], avail: true, level: 'HIGH'},
      {label: '245', upc: next[1], avail: true, level: 'LOW'}
    ]);
    assert.deepEqual(orderableFootwearSizes(row), [['240', available[1]], ['245', next[1]]]);
  }
});

test('all sold-out variants stay sold out and never enter a size catalog', () => {
  const row = product(sold, ['240', available[1], 'OOS']);
  assert.deepEqual(krStockSizes(row), [{label: '240', upc: sold[1], avail: false, level: 'OOS'}]);
  assert.deepEqual(orderableFootwearSizes(row), []);
});

test('two orderable options keep the first valid code for each label', () => {
  const row = product(['235', '198727669843', 'LOW'], ['235', available[1], 'HIGH'],
    ['240', '198727669966', 'HIGH'], ['295', '193152246966', 'HIGH']);
  assert.deepEqual(orderableFootwearSizes(row), [
    ['235', '198727669843'], ['240', '198727669966'], ['295', '193152246966']
  ]);
});

test('inactive and non-web products cannot become orderable', () => {
  for (const fields of [{status: 'INACTIVE'}, {channels: ['NikeApp']}]) {
    const row = product(available);
    Object.assign(row.merchProduct, fields);
    assert.equal(krStockSizes(row)[0].avail, false);
    assert.deepEqual(orderableFootwearSizes(row), []);
  }
});

test('localized labels are normalized before grouping', () => {
  const row = product(['KR S / US XS', sold[1], 'OOS'], ['S', available[1], 'HIGH'],
    ['원 사이즈', next[1], 'HIGH']);
  assert.deepEqual(krStockSizes(row).map(s => [s.label, s.upc]), [['S', available[1]], ['ONE SIZE', next[1]]]);
});

test('invalid checksums cannot hide stock or produce an order with the wrong UPC', () => {
  const invalid = ['240', '193152246851', 'HIGH'];
  assert.throws(() => krStockSizes(product(sold, invalid)), StockDataError);
  assert.deepEqual(orderableFootwearSizes(product(invalid, available)), [['240', available[1]]]);
});

test('incomplete or contradictory inventory is not a sold-out response', () => {
  assert.throws(() => krStockSizes(product()), StockDataError);
  const row = product(sold, available);
  row.availableSkus[0].available = false;
  assert.throws(() => krStockSizes(row), StockDataError);
  row.availableSkus.shift();
  assert.throws(() => orderableFootwearSizes(row), StockDataError);
});

test('a US shoe size cannot stand in for a missing KR label', () => {
  const row = product(available);
  row.skus[0].countrySpecifications = [{country: 'US', localizedSize: '6'}];
  row.skus[0].nikeSize = '6';
  assert.throws(() => krStockSizes(row), StockDataError);
});
