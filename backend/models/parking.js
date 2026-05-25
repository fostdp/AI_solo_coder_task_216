const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let parkingSpots = [];
let reservations = [];
const RATE_PER_MINUTE = 0.1;
const RESERVATION_EXPIRE_MINUTES = 30;

const SPOT_TYPES = {
  NORMAL: 'normal',
  LONG_TERM: 'long_term',
  SHARED: 'shared'
};

const LONG_TERM_MONTHLY_FEE = 300;
const LONG_TERM_QUARTERLY_FEE = 800;
const SHARED_PLATFORM_SHARE = 0.2;

let stateVersion = 0;
let checkInterval = null;

const getStateVersion = () => stateVersion;
const incrementStateVersion = () => { 
  stateVersion++; 
  return stateVersion; 
};

const resetAllState = () => {
  parkingSpots = [];
  reservations = [];
  stateVersion = 0;
};

const startAutoCheck = () => {
  if (checkInterval) clearInterval(checkInterval);
  checkInterval = setInterval(checkExpiredReservations, 10 * 1000);
};

const stopAutoCheck = () => {
  if (checkInterval) {
    clearInterval(checkInterval);
    checkInterval = null;
  }
};

const initParkingSpots = () => {
  const spots = [];
  
  for (let row = 1; row <= 3; row++) {
    for (let col = 1; col <= 5; col++) {
      const id = `A${row}-${col}`;
      
      let type = SPOT_TYPES.NORMAL;
      if (row === 1 && col <= 2) type = SPOT_TYPES.LONG_TERM;
      if (row === 3 && col >= 4) type = SPOT_TYPES.SHARED;
      
      spots.push({
        id,
        type,
        status: 'available',
        locked: true,
        currentOrder: null,
        reservation: null,
        longTerm: null,
        shared: null,
        row,
        col,
        lastUpdated: Date.now()
      });
    }
  }
  parkingSpots = spots;
};

const getAllSpots = () => parkingSpots.map(s => ({
  ...s,
  reservation: s.reservation ? {
    ...s.reservation,
    remainingSeconds: s.reservation.status === 'active' 
      ? Math.max(0, Math.ceil((s.reservation.expiresAt - Date.now()) / 1000))
      : 0
  } : null,
  longTerm: s.longTerm ? {
    ...s.longTerm,
    remainingDays: Math.ceil((s.longTerm.expiresAt - Date.now()) / (24 * 60 * 60 * 1000))
  } : null
}));

const getSpotById = (id) => parkingSpots.find(s => s.id === id);

const updateSpot = (id, updates) => {
  const spot = getSpotById(id);
  if (spot) {
    Object.assign(spot, updates, { lastUpdated: Date.now() });
    incrementStateVersion();
  }
  return spot;
};

const canSpotBeReserved = (spotId, userId) => {
  const spot = getSpotById(spotId);
  if (!spot) return { canReserve: false, reason: '车位不存在' };
  
  if (spot.type === SPOT_TYPES.LONG_TERM && spot.longTerm) {
    if (spot.longTerm.userId !== userId) {
      return { canReserve: false, reason: '该车位为常租车，请使用您自己的常租车' };
    }
  }
  
  if (spot.type === SPOT_TYPES.SHARED && spot.shared) {
    const now = Date.now();
    const sharedInfo = spot.shared;
    
    const isWithinSharedHours = (currentTime, startTime, endTime) => {
      const currentMinutes = (currentTime.getHours() * 60) + currentTime.getMinutes();
      const startMinutes = parseInt(startTime.split(':')[0]) * 60 + parseInt(startTime.split(':')[1]);
      const endMinutes = parseInt(endTime.split(':')[0]) * 60 + parseInt(endTime.split(':')[1]);
      return currentMinutes >= startMinutes && currentMinutes < endMinutes;
    };
    
    const nowDate = new Date(now);
    if (!isWithinSharedHours(nowDate, sharedInfo.shareStartTime, sharedInfo.shareEndTime)) {
      return { canReserve: false, reason: '该共享车位当前不在共享时段内' };
    }
  }
  
  if (spot.status !== 'available') {
    return { canReserve: false, reason: '车位不可用' };
  }
  
  return { canReserve: true, reason: null };
};

const createReservation = (spotId, userId, duration) => {
  const check = canSpotBeReserved(spotId, userId);
  if (!check.canReserve) return null;
  
  const spot = getSpotById(spotId);
  const now = Date.now();
  
  const reservation = {
    id: generateUUID(),
    spotId,
    userId,
    createdAt: now,
    expiresAt: now + RESERVATION_EXPIRE_MINUTES * 60 * 1000,
    duration,
    status: 'active',
    used: false
  };
  
  reservations.push(reservation);
  updateSpot(spotId, { status: 'reserved', reservation });
  
  return reservation;
};

const markReservationAsUsed = (id) => {
  const reservation = getReservationById(id);
  if (reservation) {
    reservation.used = true;
    reservation.status = 'completed';
  }
  return reservation;
};

const getReservationById = (id) => reservations.find(r => r.id === id);

const cancelReservation = (id) => {
  const reservation = getReservationById(id);
  if (!reservation) return null;
  
  reservation.status = 'cancelled';
  updateSpot(reservation.spotId, { status: 'available', reservation: null });
  
  return reservation;
};

const checkExpiredReservations = () => {
  const now = Date.now();
  reservations.forEach(r => {
    if (r.status === 'active' && !r.used && r.expiresAt < now) {
      console.log(`[系统] 预约 ${r.id} 超时，自动取消`);
      cancelReservation(r.id);
    }
  });
};

const isReservationValid = (id) => {
  const r = getReservationById(id);
  if (!r) return false;
  if (r.status !== 'active') return false;
  if (r.used) return false;
  return r.expiresAt >= Date.now();
};

module.exports = {
  initParkingSpots,
  getAllSpots,
  getSpotById,
  updateSpot,
  createReservation,
  getReservationById,
  cancelReservation,
  markReservationAsUsed,
  isReservationValid,
  canSpotBeReserved,
  getStateVersion,
  checkExpiredReservations,
  resetAllState,
  startAutoCheck,
  stopAutoCheck,
  RATE_PER_MINUTE,
  RESERVATION_EXPIRE_MINUTES,
  SPOT_TYPES,
  LONG_TERM_MONTHLY_FEE,
  LONG_TERM_QUARTERLY_FEE,
  SHARED_PLATFORM_SHARE
};
