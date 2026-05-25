const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let orders = [];

const { getSpotById, updateSpot, RATE_PER_MINUTE, SPOT_TYPES } = require('./parking');
const { calculateSharedEarnings } = require('./shared');
const { recordEntry, recordExit } = require('./trajectory');
const { captureEntryPhoto, captureExitPhoto, generateRandomPlate } = require('./photos');

const createOrder = (spotId, userId, qrCode, plateNumber = null) => {
  const spot = getSpotById(spotId);
  if (!spot) return null;
  
  const actualPlate = plateNumber || generateRandomPlate();
  
  const entryPhoto = captureEntryPhoto(spotId, actualPlate);
  const trajectoryEntry = recordEntry(spotId, userId, actualPlate, null);
  
  const order = {
    id: generateUUID(),
    spotId,
    userId,
    qrCode,
    plateNumber: actualPlate,
    startTime: Date.now(),
    endTime: null,
    amount: 0,
    status: 'active',
    entryPhotoId: entryPhoto.id,
    exitPhotoId: null,
    trajectoryEntryId: trajectoryEntry.id,
    trajectoryExitId: null,
    isShared: spot.type === SPOT_TYPES.SHARED && spot.shared !== null,
    sharedEarnings: null
  };
  
  trajectoryEntry.orderId = order.id;
  
  orders.push(order);
  updateSpot(spotId, { status: 'occupied', locked: false, currentOrder: order });
  
  console.log(`[订单] 创建订单 ${order.id.substring(0, 8)}: 车位 ${spotId}, 用户 ${userId}, 车牌 ${actualPlate}`);
  
  return order;
};

const getOrderById = (id) => orders.find(o => o.id === id);

const getActiveOrderBySpot = (spotId) => orders.find(o => o.spotId === spotId && o.status === 'active');

const getOrdersByUserId = (userId) => orders.filter(o => o.userId === userId);

const completeOrder = (id) => {
  const order = getOrderById(id);
  if (!order || order.status !== 'active') return null;
  
  const spot = getSpotById(order.spotId);
  if (!spot) return null;
  
  order.endTime = Date.now();
  const durationMinutes = Math.ceil((order.endTime - order.startTime) / (1000 * 60));
  
  let actualRate = RATE_PER_MINUTE;
  if (order.isShared && spot.shared && spot.shared.ratePerMinute) {
    actualRate = spot.shared.ratePerMinute;
  }
  
  order.amount = (durationMinutes * actualRate).toFixed(2);
  order.status = 'completed';
  
  const exitPhoto = captureExitPhoto(order.spotId, order.plateNumber);
  order.exitPhotoId = exitPhoto.id;
  
  const trajectoryExit = recordExit(order.spotId, order.userId, order.plateNumber, order.id, parseFloat(order.amount));
  order.trajectoryExitId = trajectoryExit.id;
  
  if (order.isShared) {
    order.sharedEarnings = calculateSharedEarnings(order.spotId, order.amount, durationMinutes);
  }
  
  updateSpot(order.spotId, { status: 'available', locked: true, currentOrder: null });
  
  console.log(`[订单] 完成订单 ${order.id.substring(0, 8)}: 时长 ${durationMinutes} 分钟, 费用 ¥${order.amount}`);
  
  return order;
};

const getAllOrders = () => orders;

const getActiveOrders = () => orders.filter(o => o.status === 'active');

const getCompletedOrders = () => orders.filter(o => o.status === 'completed');

const resetOrdersState = () => {
  orders = [];
};

module.exports = {
  createOrder,
  getOrderById,
  getActiveOrderBySpot,
  getOrdersByUserId,
  completeOrder,
  getAllOrders,
  getActiveOrders,
  getCompletedOrders,
  resetOrdersState
};
