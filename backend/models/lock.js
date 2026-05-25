const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

const lockState = {};
const { getSpotById, updateSpot, getReservationById, cancelReservation, markReservationAsUsed, isReservationValid, SPOT_TYPES } = require('../models/parking');
const { createOrder, getActiveOrderBySpot, completeOrder } = require('../models/order');

const generateQRCode = (spotId) => {
  return `${generateUUID()}-${spotId}`;
};

const lowerLock = (spotId, qrCode, userId, plateNumber = null) => {
  const spot = getSpotById(spotId);
  if (!spot) return { success: false, error: '车位不存在' };
  
  if (spot.reservation) {
    const reservation = getReservationById(spot.reservation.id);
    if (reservation) {
      if (!isReservationValid(reservation.id)) {
        cancelReservation(reservation.id);
        return { success: false, error: '预约已过期，请重新预约' };
      }
      if (reservation.userId !== userId) {
        return { success: false, error: '该车位已被他人预约' };
      }
      markReservationAsUsed(reservation.id);
    }
  }
  
  if (spot.type === SPOT_TYPES.LONG_TERM && spot.longTerm) {
    if (spot.longTerm.userId !== userId) {
      return { success: false, error: '该车为常租车，仅限车主使用' };
    }
  }
  
  if (spot.status !== 'available' && spot.status !== 'reserved') {
    return { success: false, error: '车位不可用' };
  }
  
  const order = createOrder(spotId, userId, qrCode, plateNumber);
  
  return { success: true, message: '地锁已降下', order };
};

const raiseLock = (spotId) => {
  const spot = getSpotById(spotId);
  if (!spot) return { success: false, error: '车位不存在' };
  
  if (spot.status !== 'occupied') {
    return { success: false, error: '车位未被占用' };
  }
  
  const activeOrder = getActiveOrderBySpot(spotId);
  if (!activeOrder) {
    updateSpot(spotId, { status: 'available', locked: true, currentOrder: null });
    return { success: true, message: '地锁已升起（无订单）', order: null };
  }
  
  const order = completeOrder(activeOrder.id);
  
  console.log(`[系统] 车位 ${spotId} 车辆驶离，费用: ¥${order.amount}`);
  
  return { success: true, message: '地锁已升起', order };
};

const getLockStatus = (spotId) => {
  const spot = getSpotById(spotId);
  if (!spot) return { success: false, error: '车位不存在' };
  
  return { success: true, locked: spot.locked, status: spot.status, lastUpdated: spot.lastUpdated };
};

const simulateDeparture = (spotId) => {
  return raiseLock(spotId);
};

module.exports = {
  generateQRCode,
  lowerLock,
  raiseLock,
  getLockStatus,
  simulateDeparture
};
