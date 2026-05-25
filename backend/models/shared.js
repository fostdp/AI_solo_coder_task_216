const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let sharedSpotsConfig = [];
let sharedEarnings = [];

const { getSpotById, updateSpot, SPOT_TYPES, SHARED_PLATFORM_SHARE, RATE_PER_MINUTE } = require('./parking');

const registerSharedSpot = (spotId, ownerUserId, shareStartTime = '09:00', shareEndTime = '18:00', customRate = null) => {
  const spot = getSpotById(spotId);
  if (!spot) return { success: false, error: '车位不存在' };
  if (spot.type !== SPOT_TYPES.SHARED) {
    return { success: false, error: '该车位不是共享类型' };
  }
  if (spot.shared) {
    return { success: false, error: '该车位已设置共享' };
  }
  
  const config = {
    id: generateUUID(),
    spotId,
    ownerUserId,
    shareStartTime,
    shareEndTime,
    ratePerMinute: customRate || RATE_PER_MINUTE,
    platformShare: SHARED_PLATFORM_SHARE,
    isActive: true,
    totalEarnings: 0,
    platformEarnings: 0,
    ownerEarnings: 0,
    usageCount: 0,
    createdAt: Date.now()
  };
  
  sharedSpotsConfig.push(config);
  
  updateSpot(spotId, {
    shared: {
      id: config.id,
      ownerUserId,
      shareStartTime,
      shareEndTime,
      ratePerMinute: config.ratePerMinute
    }
  });
  
  console.log(`[共享] 车位 ${spotId} 已设置共享，时段: ${shareStartTime} - ${shareEndTime}`);
  
  return { success: true, config };
};

const getSharedConfigById = (id) => sharedSpotsConfig.find(s => s.id === id);

const getSharedConfigBySpotId = (spotId) => sharedSpotsConfig.find(s => s.spotId === spotId);

const getSharedConfigsByOwner = (ownerUserId) => sharedSpotsConfig.filter(s => s.ownerUserId === ownerUserId);

const getAllSharedConfigs = () => [...sharedSpotsConfig];

const updateSharedConfig = (configId, updates) => {
  const config = getSharedConfigById(configId);
  if (!config) return { success: false, error: '共享配置不存在' };
  
  const allowedUpdates = ['shareStartTime', 'shareEndTime', 'ratePerMinute', 'isActive'];
  Object.keys(updates).forEach(key => {
    if (allowedUpdates.includes(key)) {
      config[key] = updates[key];
    }
  });
  
  const spot = getSpotById(config.spotId);
  if (spot && spot.shared) {
    updateSpot(config.spotId, {
      shared: {
        ...spot.shared,
        shareStartTime: config.shareStartTime,
        shareEndTime: config.shareEndTime,
        ratePerMinute: config.ratePerMinute
      }
    });
  }
  
  return { success: true, config };
};

const deactivateSharedSpot = (configId) => {
  return updateSharedConfig(configId, { isActive: false });
};

const activateSharedSpot = (configId) => {
  return updateSharedConfig(configId, { isActive: true });
};

const calculateSharedEarnings = (spotId, amount, durationMinutes) => {
  const config = getSharedConfigBySpotId(spotId);
  if (!config) return null;
  
  const platformAmount = (parseFloat(amount) * config.platformShare).toFixed(2);
  const ownerAmount = (parseFloat(amount) - parseFloat(platformAmount)).toFixed(2);
  
  const earning = {
    id: generateUUID(),
    configId: config.id,
    spotId,
    amount: parseFloat(amount),
    platformAmount: parseFloat(platformAmount),
    ownerAmount: parseFloat(ownerAmount),
    durationMinutes,
    timestamp: Date.now()
  };
  
  sharedEarnings.push(earning);
  
  config.totalEarnings += parseFloat(amount);
  config.platformEarnings += parseFloat(platformAmount);
  config.ownerEarnings += parseFloat(ownerAmount);
  config.usageCount++;
  
  console.log(`[共享] 车位 ${spotId} 收益: 总 ¥${amount}，平台 ¥${platformAmount}，车主 ¥${ownerAmount}`);
  
  return earning;
};

const getEarningsByConfig = (configId) => sharedEarnings.filter(e => e.configId === configId);

const getEarningsByOwner = (ownerUserId) => {
  const ownerConfigs = getSharedConfigsByOwner(ownerUserId);
  const configIds = ownerConfigs.map(c => c.id);
  return sharedEarnings.filter(e => configIds.includes(e.configId));
};

const getSpotSharingSummary = (spotId) => {
  const config = getSharedConfigBySpotId(spotId);
  if (!config) return null;
  
  return {
    spotId,
    config,
    earnings: getEarningsByConfig(config.id),
    summary: {
      totalEarnings: config.totalEarnings,
      platformEarnings: config.platformEarnings,
      ownerEarnings: config.ownerEarnings,
      usageCount: config.usageCount
    }
  };
};

const resetSharedState = () => {
  sharedSpotsConfig = [];
  sharedEarnings = [];
};

module.exports = {
  registerSharedSpot,
  getSharedConfigById,
  getSharedConfigBySpotId,
  getSharedConfigsByOwner,
  getAllSharedConfigs,
  updateSharedConfig,
  deactivateSharedSpot,
  activateSharedSpot,
  calculateSharedEarnings,
  getEarningsByConfig,
  getEarningsByOwner,
  getSpotSharingSummary,
  resetSharedState,
  SHARED_PLATFORM_SHARE
};
