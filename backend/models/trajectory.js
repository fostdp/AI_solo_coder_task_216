const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let parkingTrajectories = [];

const recordEntry = (spotId, userId, plateNumber, orderId = null) => {
  const entry = {
    id: generateUUID(),
    type: 'entry',
    spotId,
    userId,
    plateNumber,
    orderId,
    timestamp: Date.now(),
    location: {
      spotId,
      entryGate: generateRandomGate()
    }
  };
  
  parkingTrajectories.push(entry);
  
  console.log(`[轨迹] 用户 ${userId} 车辆 ${plateNumber} 驶入车位 ${spotId}`);
  
  return entry;
};

const recordExit = (spotId, userId, plateNumber, orderId = null, fee = 0) => {
  const exit = {
    id: generateUUID(),
    type: 'exit',
    spotId,
    userId,
    plateNumber,
    orderId,
    fee,
    timestamp: Date.now(),
    location: {
      spotId,
      exitGate: generateRandomGate()
    }
  };
  
  parkingTrajectories.push(exit);
  
  console.log(`[轨迹] 用户 ${userId} 车辆 ${plateNumber} 驶出车位 ${spotId}，费用: ¥${fee}`);
  
  return exit;
};

const generateRandomGate = () => {
  const gates = ['A1', 'A2', 'B1', 'B2', 'C1'];
  return gates[Math.floor(Math.random() * gates.length)];
};

const getTrajectoriesByUserId = (userId, limit = 50) => {
  return parkingTrajectories
    .filter(t => t.userId === userId)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
};

const getTrajectoriesBySpotId = (spotId, limit = 50) => {
  return parkingTrajectories
    .filter(t => t.spotId === spotId)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
};

const getTrajectoriesByPlateNumber = (plateNumber, limit = 50) => {
  return parkingTrajectories
    .filter(t => t.plateNumber === plateNumber)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
};

const getParkingSessions = (userId) => {
  const trajectories = getTrajectoriesByUserId(userId);
  const sortedTrajectories = [...trajectories].sort((a, b) => a.timestamp - b.timestamp);
  
  const sessions = [];
  const entryMap = new Map();
  
  sortedTrajectories.forEach(t => {
    if (t.type === 'entry') {
      entryMap.set(t.orderId || t.spotId, t);
    } else if (t.type === 'exit') {
      const entry = entryMap.get(t.orderId || t.spotId);
      if (entry) {
        sessions.push({
          sessionId: t.orderId || generateUUID(),
          spotId: t.spotId,
          plateNumber: t.plateNumber,
          entryTime: entry.timestamp,
          exitTime: t.timestamp,
          duration: t.timestamp - entry.timestamp,
          fee: t.fee,
          entryGate: entry.location.entryGate,
          exitGate: t.location.exitGate
        });
        entryMap.delete(t.orderId || t.spotId);
      }
    }
  });
  
  return sessions.sort((a, b) => b.exitTime - a.exitTime);
};

const getCurrentParkingStatus = (userId) => {
  const allTrajectories = getTrajectoriesByUserId(userId);
  
  const spotStatus = new Map();
  
  allTrajectories.forEach(t => {
    const current = spotStatus.get(t.spotId) || { entryCount: 0, exitCount: 0 };
    if (t.type === 'entry') current.entryCount++;
    else current.exitCount++;
    spotStatus.set(t.spotId, current);
  });
  
  const currentlyParked = [];
  spotStatus.forEach((status, spotId) => {
    if (status.entryCount > status.exitCount) {
      const lastEntry = allTrajectories.find(t => t.spotId === spotId && t.type === 'entry');
      if (lastEntry) {
        currentlyParked.push({
          spotId,
          plateNumber: lastEntry.plateNumber,
          entryTime: lastEntry.timestamp,
          parkedDuration: Date.now() - lastEntry.timestamp
        });
      }
    }
  });
  
  return currentlyParked;
};

const getTrajectoryById = (id) => parkingTrajectories.find(t => t.id === id);

const getAllTrajectories = (limit = 200) => {
  return [...parkingTrajectories]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, limit);
};

const resetTrajectoryState = () => {
  parkingTrajectories = [];
};

module.exports = {
  recordEntry,
  recordExit,
  getTrajectoriesByUserId,
  getTrajectoriesBySpotId,
  getTrajectoriesByPlateNumber,
  getParkingSessions,
  getCurrentParkingStatus,
  getTrajectoryById,
  getAllTrajectories,
  resetTrajectoryState
};
