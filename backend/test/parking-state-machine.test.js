const assert = require('assert');

const originalDateNow = Date.now;
let mockTime = 0;
const mockDateNow = () => mockTime;

const setMockTime = (time) => {
  mockTime = time;
  Date.now = mockDateNow;
};

const advanceTime = (ms) => {
  mockTime += ms;
  Date.now = mockDateNow;
};

const resetTime = () => {
  Date.now = originalDateNow;
  mockTime = 0;
};

console.log('==============================================');
console.log('🚗 车位状态机测试套件');
console.log('==============================================\n');

let passed = 0;
let failed = 0;

const test = (name, fn) => {
  try {
    fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (error) {
    console.log(`❌ FAIL: ${name}`);
    console.log(`   错误: ${error.message}`);
    failed++;
  }
};

const MINUTE = 60 * 1000;
const SECOND = 1000;

console.log('\n--- 初始化测试环境 ---');
setMockTime(Date.now());

const parking = require('../models/parking');
const order = require('../models/order');
const lock = require('../models/lock');

parking.stopAutoCheck();

const resetTestState = () => {
  parking.resetAllState();
  order.resetOrdersState();
  parking.initParkingSpots();
};

console.log('初始时间:', new Date(mockTime).toLocaleString());

console.log('\n==============================================');
console.log('测试场景1: 基础状态流转');
console.log('==============================================\n');

test('初始化后所有车位应为available', () => {
  resetTestState();
  const spots = parking.getAllSpots();
  
  assert.strictEqual(spots.length, 15, '应该有15个车位');
  spots.forEach(spot => {
    assert.strictEqual(spot.status, 'available', `车位${spot.id}状态应为available`);
    assert.strictEqual(spot.locked, true, `车位${spot.id}地锁应处于升起状态`);
  });
});

test('初始状态版本号应为0', () => {
  resetTestState();
  const version = parking.getStateVersion();
  assert.strictEqual(version, 0, '初始版本号应为0');
});

console.log('\n==============================================');
console.log('测试场景2: 预约流程 (available -> reserved)');
console.log('==============================================\n');

test('空闲车位可以成功预约', () => {
  resetTestState();
  const reservation = parking.createReservation('A1-1', 'USER_001', 60);
  
  assert.ok(reservation, '预约应该成功创建');
  assert.strictEqual(reservation.spotId, 'A1-1', '预约车位号正确');
  assert.strictEqual(reservation.userId, 'USER_001', '预约用户ID正确');
  assert.strictEqual(reservation.status, 'active', '预约状态应为active');
  assert.strictEqual(reservation.used, false, '预约不应标记为已使用');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'reserved', '车位状态应变为reserved');
});

test('预约后版本号应该增加', () => {
  resetTestState();
  const versionBefore = parking.getStateVersion();
  parking.createReservation('A1-1', 'USER_001', 60);
  const versionAfter = parking.getStateVersion();
  
  assert.ok(versionAfter > versionBefore, '预约操作后版本号应增加');
});

test('已预约车位不能再次预约', () => {
  resetTestState();
  parking.createReservation('A1-1', 'USER_001', 60);
  const reservation2 = parking.createReservation('A1-1', 'USER_002', 60);
  
  assert.strictEqual(reservation2, null, '已预约车位不能再次预约');
});

test('非空闲车位不能预约', () => {
  resetTestState();
  parking.updateSpot('A1-2', { status: 'occupied', locked: false });
  const reservation = parking.createReservation('A1-2', 'USER_001', 60);
  
  assert.strictEqual(reservation, null, '已占用车位不能预约');
});

console.log('\n==============================================');
console.log('测试场景3: 预约超时取消');
console.log('==============================================\n');

test('预约创建后30分钟内有效', () => {
  resetTestState();
  const startTime = mockTime;
  const reservation = parking.createReservation('A1-1', 'USER_001', 60);
  
  advanceTime(29 * MINUTE);
  const isValid = parking.isReservationValid(reservation.id);
  assert.strictEqual(isValid, true, '29分钟后预约仍然有效');
  
  advanceTime(2 * MINUTE);
  const isValidAfter = parking.isReservationValid(reservation.id);
  assert.strictEqual(isValidAfter, false, '31分钟后预约应失效');
  
  setMockTime(startTime);
});

test('checkExpiredReservations应取消过期预约', () => {
  resetTestState();
  const startTime = mockTime;
  
  parking.createReservation('A1-1', 'USER_001', 60);
  parking.createReservation('A1-2', 'USER_002', 60);
  
  advanceTime(31 * MINUTE);
  
  parking.checkExpiredReservations();
  
  const spot1 = parking.getSpotById('A1-1');
  const spot2 = parking.getSpotById('A1-2');
  
  assert.strictEqual(spot1.status, 'available', '过期预约应被取消，车位变为空闲');
  assert.strictEqual(spot2.status, 'available', '过期预约应被取消，车位变为空闲');
  
  setMockTime(startTime);
});

test('未过期预约不应被checkExpiredReservations取消', () => {
  resetTestState();
  const startTime = mockTime;
  
  parking.createReservation('A1-1', 'USER_001', 60);
  
  advanceTime(15 * MINUTE);
  
  parking.checkExpiredReservations();
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'reserved', '未过期预约不应被取消');
  
  setMockTime(startTime);
});

test('已使用的预约不会被超时取消', () => {
  resetTestState();
  const startTime = mockTime;
  
  const reservation = parking.createReservation('A1-1', 'USER_001', 60);
  parking.markReservationAsUsed(reservation.id);
  
  advanceTime(2 * 24 * 60 * MINUTE);
  
  parking.checkExpiredReservations();
  
  const r = parking.getReservationById(reservation.id);
  assert.notStrictEqual(r.status, 'cancelled', '已使用预约不会被超时取消');
  
  setMockTime(startTime);
});

console.log('\n==============================================');
console.log('测试场景4: 扫码降锁 (reserved -> occupied)');
console.log('==============================================\n');

test('预约用户扫码成功降锁', () => {
  resetTestState();
  parking.createReservation('A1-1', 'USER_001', 60);
  const qrCode = lock.generateQRCode('A1-1');
  
  const result = lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  assert.strictEqual(result.success, true, '扫码应成功');
  assert.strictEqual(result.message, '地锁已降下', '消息正确');
  assert.ok(result.order, '应创建订单');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'occupied', '车位应变为occupied');
  assert.strictEqual(spot.locked, false, '地锁应降下');
});

test('非预约用户不能扫码他人预约的车位', () => {
  resetTestState();
  parking.createReservation('A1-1', 'USER_001', 60);
  const qrCode = lock.generateQRCode('A1-1');
  
  const result = lock.lowerLock('A1-1', qrCode, 'USER_002');
  
  assert.strictEqual(result.success, false, '非预约用户扫码应失败');
  assert.strictEqual(result.error, '该车位已被他人预约', '错误消息正确');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'reserved', '车位状态应保持reserved');
});

test('空闲车位也可以直接扫码（无预约）', () => {
  resetTestState();
  const qrCode = lock.generateQRCode('A1-1');
  
  const result = lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  assert.strictEqual(result.success, true, '空闲车位扫码应成功');
  assert.ok(result.order, '应创建订单');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'occupied', '车位应变为occupied');
});

test('扫码后预约标记为已使用', () => {
  resetTestState();
  const reservation = parking.createReservation('A1-1', 'USER_001', 60);
  const qrCode = lock.generateQRCode('A1-1');
  
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  const updatedReservation = parking.getReservationById(reservation.id);
  assert.strictEqual(updatedReservation.used, true, '预约应标记为已使用');
  assert.strictEqual(updatedReservation.status, 'completed', '预约状态应为completed');
});

test('已占用车位不能再次扫码', () => {
  resetTestState();
  const qrCode = lock.generateQRCode('A1-1');
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  const qrCode2 = lock.generateQRCode('A1-1');
  const result = lock.lowerLock('A1-1', qrCode2, 'USER_002');
  
  assert.strictEqual(result.success, false, '已占用车位不能再次扫码');
});

console.log('\n==============================================');
console.log('测试场景5: 驶离检测补偿 (occupied -> available)');
console.log('==============================================\n');

test('车辆驶离地锁自动升起并结算', () => {
  resetTestState();
  const startTime = mockTime;
  
  const qrCode = lock.generateQRCode('A1-1');
  const scanResult = lock.lowerLock('A1-1', qrCode, 'USER_001');
  const orderId = scanResult.order.id;
  
  advanceTime(45 * MINUTE);
  
  const result = lock.simulateDeparture('A1-1');
  
  assert.strictEqual(result.success, true, '驶离应成功');
  assert.ok(result.order, '应返回订单');
  assert.strictEqual(result.order.status, 'completed', '订单应标记为completed');
  assert.strictEqual(result.order.id, orderId, '应为同一订单');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'available', '车位应变为available');
  assert.strictEqual(spot.locked, true, '地锁应升起');
  assert.strictEqual(spot.currentOrder, null, 'currentOrder应为null');
  
  setMockTime(startTime);
});

test('费用计算正确（每分钟0.1元）', () => {
  resetTestState();
  const startTime = mockTime;
  
  const qrCode = lock.generateQRCode('A1-1');
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  advanceTime(45 * MINUTE);
  
  const result = lock.simulateDeparture('A1-1');
  
  const expectedAmount = (45 * 0.1).toFixed(2);
  assert.strictEqual(result.order.amount, expectedAmount, `费用应为${expectedAmount}元`);
  
  setMockTime(startTime);
});

test('不足1分钟按1分钟计费', () => {
  resetTestState();
  const startTime = mockTime;
  
  const qrCode = lock.generateQRCode('A1-1');
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  advanceTime(30 * SECOND);
  
  const result = lock.simulateDeparture('A1-1');
  
  assert.strictEqual(result.order.amount, '0.10', '30秒按1分钟计费，应为0.10元');
  
  setMockTime(startTime);
});

test('驶离后车位状态更新同步', () => {
  resetTestState();
  const startTime = mockTime;
  
  const versionBefore = parking.getStateVersion();
  
  const qrCode = lock.generateQRCode('A1-1');
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  
  const versionAfterLock = parking.getStateVersion();
  assert.ok(versionAfterLock > versionBefore, '扫码后版本号应增加');
  
  advanceTime(10 * MINUTE);
  
  lock.simulateDeparture('A1-1');
  
  const versionAfterDeparture = parking.getStateVersion();
  assert.ok(versionAfterDeparture > versionAfterLock, '驶离后版本号应再次增加');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'available', '车位状态应立即变为available');
  assert.ok(spot.lastUpdated > startTime, 'lastUpdated应更新');
  
  setMockTime(startTime);
});

test('未占用车位驶离操作失败', () => {
  resetTestState();
  
  const result = lock.simulateDeparture('A1-1');
  
  assert.strictEqual(result.success, false, '未占用车位驶离应失败');
  assert.strictEqual(result.error, '车位未被占用', '错误消息正确');
});

console.log('\n==============================================');
console.log('测试场景6: 状态缓存刷新（版本号机制）');
console.log('==============================================\n');

test('无状态变化时版本号保持不变', () => {
  resetTestState();
  const v1 = parking.getStateVersion();
  const v2 = parking.getStateVersion();
  
  assert.strictEqual(v1, v2, '无操作时版本号保持不变');
});

test('每次状态变更版本号递增', () => {
  resetTestState();
  const v0 = parking.getStateVersion();
  
  parking.createReservation('A1-1', 'USER_001', 60);
  const v1 = parking.getStateVersion();
  assert.strictEqual(v1, v0 + 1, '预约后版本号+1');
  
  parking.cancelReservation(parking.getSpotById('A1-1').reservation.id);
  const v2 = parking.getStateVersion();
  assert.strictEqual(v2, v1 + 1, '取消预约后版本号+1');
  
  const qrCode = lock.generateQRCode('A1-1');
  lock.lowerLock('A1-1', qrCode, 'USER_001');
  const v3 = parking.getStateVersion();
  assert.strictEqual(v3, v2 + 1, '扫码后版本号+1');
  
  lock.simulateDeparture('A1-1');
  const v4 = parking.getStateVersion();
  assert.strictEqual(v4, v3 + 1, '驶离后版本号+1');
});

test('客户端可以基于版本号做增量更新', () => {
  resetTestState();
  
  const clientVersion = parking.getStateVersion();
  
  const serverVersion1 = parking.getStateVersion();
  const hasChanges1 = clientVersion !== serverVersion1;
  assert.strictEqual(hasChanges1, false, '初始状态无变化');
  
  parking.createReservation('A1-1', 'USER_001', 60);
  
  const serverVersion2 = parking.getStateVersion();
  const hasChanges2 = clientVersion !== serverVersion2;
  assert.strictEqual(hasChanges2, true, '有操作后检测到变化');
  
  const newClientVersion = serverVersion2;
  
  const serverVersion3 = parking.getStateVersion();
  const hasChanges3 = newClientVersion !== serverVersion3;
  assert.strictEqual(hasChanges3, false, '更新客户端版本后无变化');
});

test('不同车位操作独立递增版本号', () => {
  resetTestState();
  const v0 = parking.getStateVersion();
  
  parking.createReservation('A1-1', 'USER_001', 60);
  const v1 = parking.getStateVersion();
  assert.strictEqual(v1, v0 + 1);
  
  parking.createReservation('A1-2', 'USER_002', 60);
  const v2 = parking.getStateVersion();
  assert.strictEqual(v2, v1 + 1);
  
  parking.createReservation('A1-3', 'USER_003', 60);
  const v3 = parking.getStateVersion();
  assert.strictEqual(v3, v2 + 1);
});

console.log('\n==============================================');
console.log('测试场景7: 边界情况和异常处理');
console.log('==============================================\n');

test('不存在的车位操作应失败', () => {
  resetTestState();
  
  const reservation = parking.createReservation('INVALID-1', 'USER_001', 60);
  assert.strictEqual(reservation, null, '不存在的车位不能预约');
  
  const spot = parking.getSpotById('INVALID-1');
  assert.strictEqual(spot, undefined, 'getSpotById返回undefined');
  
  const lockResult = lock.lowerLock('INVALID-1', 'qr', 'USER_001');
  assert.strictEqual(lockResult.success, false, '不存在的车位不能扫码');
  
  const departureResult = lock.simulateDeparture('INVALID-1');
  assert.strictEqual(departureResult.success, false, '不存在的车位不能驶离');
});

test('查询不存在的预约返回null', () => {
  resetTestState();
  
  const reservation = parking.getReservationById('non-existent-id');
  assert.strictEqual(reservation, undefined, '不存在的预约返回undefined');
  
  const isValid = parking.isReservationValid('non-existent-id');
  assert.strictEqual(isValid, false, '不存在的预约无效');
});

test('已取消的预约无效', () => {
  resetTestState();
  const reservation = parking.createReservation('A1-1', 'USER_001', 60);
  
  parking.cancelReservation(reservation.id);
  
  const isValid = parking.isReservationValid(reservation.id);
  assert.strictEqual(isValid, false, '已取消的预约无效');
});

test('订单完成后状态正确', () => {
  resetTestState();
  const startTime = mockTime;
  
  const qrCode = lock.generateQRCode('A1-1');
  const scanResult = lock.lowerLock('A1-1', qrCode, 'USER_001');
  const orderId = scanResult.order.id;
  
  advanceTime(60 * MINUTE);
  
  lock.simulateDeparture('A1-1');
  
  const completedOrder = order.getOrderById(orderId);
  assert.strictEqual(completedOrder.status, 'completed', '订单状态应为completed');
  assert.notStrictEqual(completedOrder.endTime, null, 'endTime应设置');
  assert.ok(completedOrder.amount > 0, 'amount应大于0');
  
  const activeOrder = order.getActiveOrderBySpot('A1-1');
  assert.strictEqual(activeOrder, undefined, '没有活动订单');
  
  setMockTime(startTime);
});

console.log('\n==============================================');
console.log('测试场景8: 完整用户流程端到端测试');
console.log('==============================================\n');

test('完整流程: 预约 -> 扫码 -> 停车 -> 驶离 -> 结算', () => {
  resetTestState();
  const startTime = mockTime;
  
  console.log('   [1] 用户预约车位A1-1');
  const reservation = parking.createReservation('A1-1', 'USER_001', 120);
  assert.ok(reservation);
  assert.strictEqual(parking.getSpotById('A1-1').status, 'reserved');
  
  console.log('   [2] 等待10分钟后到达');
  advanceTime(10 * MINUTE);
  
  console.log('   [3] 扫码降锁');
  const qrCode = lock.generateQRCode('A1-1');
  const scanResult = lock.lowerLock('A1-1', qrCode, 'USER_001');
  assert.strictEqual(scanResult.success, true);
  assert.strictEqual(parking.getSpotById('A1-1').status, 'occupied');
  
  console.log('   [4] 停车1小时25分钟');
  advanceTime(85 * MINUTE);
  
  console.log('   [5] 驶离升锁');
  const departureResult = lock.simulateDeparture('A1-1');
  assert.strictEqual(departureResult.success, true);
  assert.strictEqual(parking.getSpotById('A1-1').status, 'available');
  assert.strictEqual(parking.getSpotById('A1-1').locked, true);
  
  console.log('   [6] 验证费用');
  const expectedAmount = (85 * 0.1).toFixed(2);
  assert.strictEqual(departureResult.order.amount, expectedAmount, `费用应为${expectedAmount}元`);
  
  console.log('   [7] 验证版本号变化');
  const finalVersion = parking.getStateVersion();
  assert.ok(finalVersion >= 3, '至少3次状态变更');
  
  console.log(`   ✅ 完整流程测试通过，费用: ¥${expectedAmount}`);
  
  setMockTime(startTime);
});

test('预约超时后的行为: 超时前未扫码 -> 预约取消', () => {
  resetTestState();
  const startTime = mockTime;
  
  console.log('   [1] 用户预约车位A1-1');
  parking.createReservation('A1-1', 'USER_001', 60);
  
  console.log('   [2] 等待31分钟（超过30分钟超时）');
  advanceTime(31 * MINUTE);
  
  console.log('   [3] 执行超时检查');
  parking.checkExpiredReservations();
  
  console.log('   [4] 验证状态');
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.status, 'available', '超时后车位应释放');
  
  console.log('   [5] 其他用户可以预约该车位');
  const reservation = parking.createReservation('A1-1', 'USER_002', 60);
  assert.ok(reservation, '其他用户可以预约已超时的车位');
  
  console.log('   ✅ 预约超时行为测试通过');
  
  setMockTime(startTime);
});

console.log('\n==============================================');
console.log('📊 测试结果统计');
console.log('==============================================\n');
console.log(`✅ 通过: ${passed}`);
console.log(`❌ 失败: ${failed}`);
console.log(`📊 通过率: ${((passed / (passed + failed)) * 100).toFixed(1)}%\n`);

resetTime();

process.exit(failed > 0 ? 1 : 0);
