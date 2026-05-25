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
console.log('🆕 新功能测试套件');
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
const DAY = 24 * 60 * MINUTE;

console.log('\n--- 初始化测试环境 ---');
setMockTime(Date.now());

const parking = require('../models/parking');
const longTerm = require('../models/long_term');
const shared = require('../models/shared');
const trajectory = require('../models/trajectory');
const photos = require('../models/photos');

parking.stopAutoCheck();
longTerm.stopAutoRenewalCheck();

const resetTestState = () => {
  parking.resetAllState();
  longTerm.resetLongTermState();
  shared.resetSharedState();
  trajectory.resetTrajectoryState();
  photos.resetPhotosState();
  parking.initParkingSpots();
};

console.log('初始时间:', new Date(mockTime).toLocaleString());

console.log('\n==============================================');
console.log('测试场景1: 常租车位管理');
console.log('==============================================\n');

test('常租车位类型正确', () => {
  resetTestState();
  const spot1 = parking.getSpotById('A1-1');
  const spot2 = parking.getSpotById('A1-2');
  const spot3 = parking.getSpotById('A2-1');
  
  assert.strictEqual(spot1.type, 'long_term', 'A1-1应为常租车位');
  assert.strictEqual(spot2.type, 'long_term', 'A1-2应为常租车位');
  assert.strictEqual(spot3.type, 'normal', 'A2-1应为普通车位');
});

test('常租车位创建合同成功', () => {
  resetTestState();
  const result = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly', true);
  
  assert.strictEqual(result.success, true, '创建合同应成功');
  assert.strictEqual(result.contract.spotId, 'A1-1', '合同车位正确');
  assert.strictEqual(result.contract.userId, 'USER_001', '合同用户正确');
  assert.strictEqual(result.contract.period, 'monthly', '合同周期正确');
  assert.strictEqual(result.contract.autoRenewal, true, '自动续费开启');
  
  const spot = parking.getSpotById('A1-1');
  assert.ok(spot.longTerm, '车位应标记为已常租');
  assert.strictEqual(spot.longTerm.userId, 'USER_001', '车位常租用户正确');
});

test('非长租车位不能创建常租合同', () => {
  resetTestState();
  const result = longTerm.createLongTermContract('A2-1', 'USER_001', 'monthly');
  
  assert.strictEqual(result.success, false, '创建合同应失败');
  assert.strictEqual(result.error, '该车不是常租类型', '错误消息正确');
});

test('已被长租的车位不能再次长租', () => {
  resetTestState();
  longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  const result = longTerm.createLongTermContract('A1-1', 'USER_002', 'monthly');
  
  assert.strictEqual(result.success, false, '再次长租应失败');
  assert.strictEqual(result.error, '该车位已被常租', '错误消息正确');
});

test('按月和按季费用正确', () => {
  resetTestState();
  const monthlyResult = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  assert.strictEqual(monthlyResult.contract.fee, 300, '按月费用应为300元');
  
  resetTestState();
  const quarterlyResult = longTerm.createLongTermContract('A1-2', 'USER_002', 'quarterly');
  assert.strictEqual(quarterlyResult.contract.fee, 800, '按季费用应为800元');
});

test('查询用户常租合同', () => {
  resetTestState();
  longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  longTerm.createLongTermContract('A1-2', 'USER_002', 'quarterly');
  
  const user1Contracts = longTerm.getContractsByUserId('USER_001');
  const user2Contracts = longTerm.getContractsByUserId('USER_002');
  
  assert.strictEqual(user1Contracts.length, 1, 'USER_001应有1个合同');
  assert.strictEqual(user2Contracts.length, 1, 'USER_002应有1个合同');
  assert.strictEqual(user1Contracts[0].spotId, 'A1-1', '用户1合同车位正确');
  assert.strictEqual(user2Contracts[0].spotId, 'A1-2', '用户2合同车位正确');
});

test('手动续费成功', () => {
  resetTestState();
  const createResult = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  const originalExpiresAt = createResult.contract.expiresAt;
  
  const renewResult = longTerm.renewContract(createResult.contract.id);
  
  assert.strictEqual(renewResult.success, true, '续费应成功');
  assert.strictEqual(renewResult.contract.renewalCount, 1, '续费次数应为1');
  assert.ok(renewResult.contract.expiresAt > originalExpiresAt, '过期时间应延后');
  assert.strictEqual(renewResult.renewalFee, 300, '续费费用应为300元');
});

test('取消常租合同', () => {
  resetTestState();
  const createResult = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  
  const cancelResult = longTerm.cancelContract(createResult.contract.id);
  
  assert.strictEqual(cancelResult.success, true, '取消应成功');
  assert.strictEqual(cancelResult.contract.status, 'cancelled', '合同状态应为cancelled');
  assert.strictEqual(cancelResult.contract.autoRenewal, false, '自动续费应关闭');
  
  const spot = parking.getSpotById('A1-1');
  assert.strictEqual(spot.longTerm, null, '车位常租信息应清除');
});

test('到期自动续费', () => {
  resetTestState();
  const startTime = mockTime;
  
  const createResult = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly', true);
  const originalExpiresAt = createResult.contract.expiresAt;
  
  advanceTime(31 * DAY);
  
  longTerm.checkAutoRenewal();
  
  const contract = longTerm.getContractById(createResult.contract.id);
  assert.strictEqual(contract.renewalCount, 1, '应自动续费1次');
  assert.ok(contract.expiresAt > originalExpiresAt, '过期时间应延长');
  
  setMockTime(startTime);
});

test('关闭自动续费的合同到期不自动续费', () => {
  resetTestState();
  const startTime = mockTime;
  
  const createResult = longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly', false);
  const originalExpiresAt = createResult.contract.expiresAt;
  
  advanceTime(31 * DAY);
  
  longTerm.checkAutoRenewal();
  
  const contract = longTerm.getContractById(createResult.contract.id);
  assert.strictEqual(contract.renewalCount, 0, '不应自动续费');
  
  setMockTime(startTime);
});

test('常租车主可以预约自己的车位', () => {
  resetTestState();
  longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  
  const checkResult = parking.canSpotBeReserved('A1-1', 'USER_001');
  assert.strictEqual(checkResult.canReserve, true, '常租车主应能预约自己的车位');
});

test('非车主不能预约他人常租车位', () => {
  resetTestState();
  longTerm.createLongTermContract('A1-1', 'USER_001', 'monthly');
  
  const checkResult = parking.canSpotBeReserved('A1-1', 'USER_002');
  assert.strictEqual(checkResult.canReserve, false, '非车主不能预约他人常租车位');
  assert.ok(checkResult.reason.includes('常租'), '错误消息应包含常租');
});

console.log('\n==============================================');
console.log('测试场景2: 共享车位管理');
console.log('==============================================\n');

test('共享车位类型正确', () => {
  resetTestState();
  const spot1 = parking.getSpotById('A3-4');
  const spot2 = parking.getSpotById('A3-5');
  const spot3 = parking.getSpotById('A2-5');
  
  assert.strictEqual(spot1.type, 'shared', 'A3-4应为共享车位');
  assert.strictEqual(spot2.type, 'shared', 'A3-5应为共享车位');
  assert.strictEqual(spot3.type, 'normal', 'A2-5应为普通车位');
});

test('注册共享车位配置', () => {
  resetTestState();
  const result = shared.registerSharedSpot('A3-4', 'USER_001', '09:00', '18:00', 0.15);
  
  assert.strictEqual(result.success, true, '配置共享应成功');
  assert.strictEqual(result.config.spotId, 'A3-4', '车位正确');
  assert.strictEqual(result.config.ownerUserId, 'USER_001', '车主正确');
  assert.strictEqual(result.config.shareStartTime, '09:00', '开始时间正确');
  assert.strictEqual(result.config.shareEndTime, '18:00', '结束时间正确');
  assert.strictEqual(result.config.ratePerMinute, 0.15, '费率正确');
  assert.strictEqual(result.config.platformShare, 0.2, '平台分成20%');
  
  const spot = parking.getSpotById('A3-4');
  assert.ok(spot.shared, '车位应标记为共享');
});

test('非共享车位不能设置共享', () => {
  resetTestState();
  const result = shared.registerSharedSpot('A2-1', 'USER_001');
  
  assert.strictEqual(result.success, false, '应失败');
  assert.strictEqual(result.error, '该车位不是共享类型', '错误消息正确');
});

test('已设置共享的车位不能再次设置', () => {
  resetTestState();
  shared.registerSharedSpot('A3-4', 'USER_001');
  const result = shared.registerSharedSpot('A3-4', 'USER_002');
  
  assert.strictEqual(result.success, false, '应失败');
  assert.strictEqual(result.error, '该车位已设置共享', '错误消息正确');
});

test('共享收益计算正确（平台20%，车主80%）', () => {
  resetTestState();
  shared.registerSharedSpot('A3-4', 'USER_001', '09:00', '18:00', 0.1);
  
  const earning = shared.calculateSharedEarnings('A3-4', 100, 1000);
  
  assert.strictEqual(earning.amount, 100, '总金额正确');
  assert.strictEqual(earning.platformAmount, 20, '平台分成20元');
  assert.strictEqual(earning.ownerAmount, 80, '车主应得80元');
  
  const config = shared.getSharedConfigBySpotId('A3-4');
  assert.strictEqual(config.totalEarnings, 100, '总收益正确');
  assert.strictEqual(config.platformEarnings, 20, '平台收益正确');
  assert.strictEqual(config.ownerEarnings, 80, '车主收益正确');
  assert.strictEqual(config.usageCount, 1, '使用次数正确');
});

test('查询车主共享配置', () => {
  resetTestState();
  shared.registerSharedSpot('A3-4', 'USER_001');
  shared.registerSharedSpot('A3-5', 'USER_001');
  
  const configs = shared.getSharedConfigsByOwner('USER_001');
  
  assert.strictEqual(configs.length, 2, '应有2个共享配置');
});

test('获取共享车位汇总信息', () => {
  resetTestState();
  shared.registerSharedSpot('A3-4', 'USER_001');
  shared.calculateSharedEarnings('A3-4', 100, 1000);
  shared.calculateSharedEarnings('A3-4', 50, 500);
  
  const summary = shared.getSpotSharingSummary('A3-4');
  
  assert.ok(summary, '应返回汇总信息');
  assert.strictEqual(summary.summary.totalEarnings, 150, '总收益正确');
  assert.strictEqual(summary.summary.platformEarnings, 30, '平台收益正确');
  assert.strictEqual(summary.summary.ownerEarnings, 120, '车主收益正确');
  assert.strictEqual(summary.summary.usageCount, 2, '使用次数正确');
});

test('更新共享配置', () => {
  resetTestState();
  const createResult = shared.registerSharedSpot('A3-4', 'USER_001', '09:00', '18:00', 0.1);
  
  const updateResult = shared.updateSharedConfig(createResult.config.id, {
    shareStartTime: '08:00',
    shareEndTime: '20:00',
    ratePerMinute: 0.2
  });
  
  assert.strictEqual(updateResult.success, true, '更新应成功');
  assert.strictEqual(updateResult.config.shareStartTime, '08:00', '开始时间已更新');
  assert.strictEqual(updateResult.config.shareEndTime, '20:00', '结束时间已更新');
  assert.strictEqual(updateResult.config.ratePerMinute, 0.2, '费率已更新');
});

console.log('\n==============================================');
console.log('测试场景3: 停车轨迹');
console.log('==============================================\n');

test('记录驶入轨迹', () => {
  resetTestState();
  const entry = trajectory.recordEntry('A1-1', 'USER_001', '京A12345', 'ORD-001');
  
  assert.ok(entry, '应创建驶入记录');
  assert.strictEqual(entry.type, 'entry', '类型正确');
  assert.strictEqual(entry.spotId, 'A1-1', '车位正确');
  assert.strictEqual(entry.userId, 'USER_001', '用户正确');
  assert.strictEqual(entry.plateNumber, '京A12345', '车牌正确');
  assert.ok(entry.location.entryGate, '应有入口闸口');
});

test('记录驶出轨迹', () => {
  resetTestState();
  const exit = trajectory.recordExit('A1-1', 'USER_001', '京A12345', 'ORD-001', 10.5);
  
  assert.ok(exit, '应创建驶出记录');
  assert.strictEqual(exit.type, 'exit', '类型正确');
  assert.strictEqual(exit.fee, 10.5, '费用正确');
  assert.ok(exit.location.exitGate, '应有出口闸口');
});

test('按用户查询轨迹', () => {
  resetTestState();
  trajectory.recordEntry('A1-1', 'USER_001', '京A12345');
  trajectory.recordExit('A1-1', 'USER_001', '京A12345', null, 10);
  trajectory.recordEntry('A2-1', 'USER_002', '沪B67890');
  
  const user1Trajs = trajectory.getTrajectoriesByUserId('USER_001');
  const user2Trajs = trajectory.getTrajectoriesByUserId('USER_002');
  
  assert.strictEqual(user1Trajs.length, 2, 'USER_001应有2条轨迹');
  assert.strictEqual(user2Trajs.length, 1, 'USER_002应有1条轨迹');
});

test('按车位查询轨迹', () => {
  resetTestState();
  trajectory.recordEntry('A1-1', 'USER_001', '京A12345');
  trajectory.recordExit('A1-1', 'USER_001', '京A12345', null, 10);
  trajectory.recordEntry('A2-1', 'USER_002', '沪B67890');
  
  const spotTrajs = trajectory.getTrajectoriesBySpotId('A1-1');
  
  assert.strictEqual(spotTrajs.length, 2, 'A1-1应有2条轨迹');
});

test('停车会话聚合', () => {
  resetTestState();
  const startTime = mockTime;
  
  trajectory.recordEntry('A1-1', 'USER_001', '京A12345', 'ORD-001');
  
  advanceTime(120 * MINUTE);
  
  trajectory.recordExit('A1-1', 'USER_001', '京A12345', 'ORD-001', 12);
  
  const sessions = trajectory.getParkingSessions('USER_001');
  
  assert.strictEqual(sessions.length, 1, '应有1个停车会话');
  assert.strictEqual(sessions[0].plateNumber, '京A12345', '车牌正确');
  assert.strictEqual(sessions[0].fee, 12, '费用正确');
  assert.strictEqual(sessions[0].duration, 120 * MINUTE, '时长正确');
  
  setMockTime(startTime);
});

test('当前停车状态查询', () => {
  resetTestState();
  const startTime = mockTime;
  
  trajectory.recordEntry('A1-1', 'USER_001', '京A12345');
  
  advanceTime(60 * MINUTE);
  
  const current = trajectory.getCurrentParkingStatus('USER_001');
  
  assert.strictEqual(current.length, 1, '应有1个当前停车');
  assert.strictEqual(current[0].spotId, 'A1-1', '车位正确');
  assert.ok(current[0].parkedDuration > 0, '停车时长大于0');
  
  setMockTime(startTime);
});

console.log('\n==============================================');
console.log('测试场景4: 进出场照片');
console.log('==============================================\n');

test('捕获进场照片', () => {
  resetTestState();
  const photo = photos.captureEntryPhoto('A1-1', '京A12345');
  
  assert.ok(photo, '应创建照片记录');
  assert.strictEqual(photo.type, 'entry', '类型正确');
  assert.strictEqual(photo.spotId, 'A1-1', '车位正确');
  assert.strictEqual(photo.plateNumber, '京A12345', '车牌正确');
  assert.strictEqual(photo.ocrResult.normalized, '京A12345', 'OCR结果正确');
  assert.ok(photo.metadata.cameraModel, '应有相机型号');
  assert.ok(photo.metadata.cameraIP, '应有相机IP');
});

test('捕获出场照片', () => {
  resetTestState();
  const photo = photos.captureExitPhoto('A1-1', '京A12345');
  
  assert.ok(photo, '应创建照片记录');
  assert.strictEqual(photo.type, 'exit', '类型正确');
});

test('OCR置信度在合理范围内', () => {
  resetTestState();
  const photo = photos.captureEntryPhoto('A1-1');
  const confidence = parseFloat(photo.confidence);
  
  assert.ok(confidence >= 0.92, '置信度应>=92%');
  assert.ok(confidence <= 1.0, '置信度应<=100%');
});

test('按车位查询照片', () => {
  resetTestState();
  photos.captureEntryPhoto('A1-1', '京A12345');
  photos.captureExitPhoto('A1-1', '京A12345');
  photos.captureEntryPhoto('A2-1', '沪B67890');
  
  const spotPhotos = photos.getPhotosBySpotId('A1-1');
  
  assert.strictEqual(spotPhotos.length, 2, 'A1-1应有2张照片');
});

test('按车牌查询照片', () => {
  resetTestState();
  photos.captureEntryPhoto('A1-1', '京A12345');
  photos.captureExitPhoto('A2-1', '京A12345');
  photos.captureEntryPhoto('A1-1', '沪B67890');
  
  const platePhotos = photos.getPhotosByPlateNumber('京A12345');
  
  assert.strictEqual(platePhotos.length, 2, '京A12345应有2张照片');
});

test('最新照片查询', () => {
  resetTestState();
  photos.captureEntryPhoto('A1-1', '京A12345');
  photos.captureExitPhoto('A1-1', '京A12345');
  
  const latest = photos.getLatestPhotos('A1-1');
  
  assert.ok(latest.entryPhotos.length >= 1, '应有进场照片');
  assert.ok(latest.exitPhotos.length >= 1, '应有出场照片');
  assert.ok(latest.latest.length >= 2, '应有最新照片');
});

test('车牌匹配验证', () => {
  resetTestState();
  const entryPhoto = photos.captureEntryPhoto('A1-1', '京A12345');
  const exitPhoto = photos.captureExitPhoto('A1-1', '京A12345');
  
  const result = photos.verifyPlateMatch(entryPhoto.id, exitPhoto.id);
  
  assert.strictEqual(result.match, true, '车牌应匹配');
  assert.strictEqual(result.entryPlate, '京A12345', '进场车牌正确');
  assert.strictEqual(result.exitPlate, '京A12345', '出场车牌正确');
});

test('不同车牌不匹配', () => {
  resetTestState();
  const entryPhoto = photos.captureEntryPhoto('A1-1', '京A12345');
  const exitPhoto = photos.captureExitPhoto('A1-1', '沪B67890');
  
  const result = photos.verifyPlateMatch(entryPhoto.id, exitPhoto.id);
  
  assert.strictEqual(result.match, false, '车牌不应匹配');
});

test('车位照片历史记录', () => {
  resetTestState();
  photos.captureEntryPhoto('A1-1', '京A12345');
  photos.captureExitPhoto('A1-1', '京A12345');
  
  const history = photos.getSpotPhotoHistory('A1-1');
  
  assert.strictEqual(history.length, 1, '应有1条历史记录');
  assert.ok(history[0].entry, '应有进场照片');
  assert.ok(history[0].exit, '应有出场照片');
  assert.ok(history[0].duration > 0, '有停车时长');
});

console.log('\n==============================================');
console.log('测试场景5: 综合集成测试');
console.log('==============================================\n');

test('完整流程: 预约 -> 扫码 -> 停车 -> 驶离 -> 各模块联动', () => {
  resetTestState();
  const startTime = mockTime;
  
  console.log('   [1] 预约共享车位');
  const reservation = parking.createReservation('A2-1', 'USER_001', 60);
  assert.ok(reservation);
  
  console.log('   [2] 10分钟后扫码降锁');
  advanceTime(10 * MINUTE);
  const qrCode = 'QR-TEST-001';
  
  const lock = require('../models/lock');
  const scanResult = lock.lowerLock('A2-1', qrCode, 'USER_001', '京A12345');
  assert.strictEqual(scanResult.success, true);
  
  console.log('   [3] 停车1小时');
  advanceTime(60 * MINUTE);
  
  console.log('   [4] 驶离升锁');
  const departureResult = lock.simulateDeparture('A2-1');
  assert.strictEqual(departureResult.success, true);
  
  console.log('   [5] 验证轨迹记录');
  const userTrajs = trajectory.getTrajectoriesByUserId('USER_001');
  assert.strictEqual(userTrajs.length, 2, '应有2条轨迹（进+出）');
  
  console.log('   [6] 验证照片记录');
  const spotPhotos = photos.getPhotosBySpotId('A2-1');
  assert.strictEqual(spotPhotos.length, 2, '应有2张照片（进+出）');
  
  console.log('   [7] 验证停车会话');
  const sessions = trajectory.getParkingSessions('USER_001');
  assert.strictEqual(sessions.length, 1, '应有1个停车会话');
  assert.strictEqual(sessions[0].plateNumber, '京A12345', '车牌正确');
  
  console.log('   ✅ 综合集成测试通过');
  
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
