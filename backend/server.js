const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const { initParkingSpots, getAllSpots, getSpotById, updateSpot, createReservation, getReservationById, cancelReservation, RATE_PER_MINUTE, RESERVATION_EXPIRE_MINUTES, getStateVersion, startAutoCheck, SPOT_TYPES, canSpotBeReserved } = require('./models/parking');
const { generateQRCode, lowerLock, raiseLock, getLockStatus, simulateDeparture } = require('./models/lock');
const { createOrder, getOrderById, getActiveOrderBySpot, completeOrder, getAllOrders, getOrdersByUserId } = require('./models/order');
const { createLongTermContract, getContractById, getContractsByUserId, getAllContracts, cancelContract, renewContract, CONTRACT_PERIODS, startAutoRenewalCheck } = require('./models/long_term');
const { registerSharedSpot, getSharedConfigBySpotId, getSharedConfigsByOwner, getAllSharedConfigs, updateSharedConfig, getSpotSharingSummary, getEarningsByOwner } = require('./models/shared');
const { getTrajectoriesByUserId, getParkingSessions, getCurrentParkingStatus, getTrajectoriesBySpotId } = require('./models/trajectory');
const { getPhotosBySpotId, getPhotosByPlateNumber, getPhotoById, getSpotPhotoHistory, getLatestPhotos } = require('./models/photos');

const PORT = process.env.PORT || 3004;
const FRONTEND_DIR = path.join(__dirname, '../frontend');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};

const sendJson = (res, data, statusCode = 200) => {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
};

const sendStaticFile = (res, filePath) => {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
};

const parseBody = (req) => {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
};

initParkingSpots();
startAutoCheck();
startAutoRenewalCheck();

const getAllStatus = (sinceVersion) => {
  const spots = getAllSpots();
  const orders = getAllOrders();
  const currentVersion = getStateVersion();
  
  const hasChanges = sinceVersion === undefined || sinceVersion !== currentVersion;
  
  return {
    version: currentVersion,
    hasChanges,
    spots: hasChanges ? spots : null,
    orders: hasChanges ? orders : null,
    reservationExpireMinutes: RESERVATION_EXPIRE_MINUTES,
    ratePerMinute: RATE_PER_MINUTE,
    spotTypes: SPOT_TYPES,
    serverTime: Date.now()
  };
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  if (pathname === '/' || pathname === '') {
    sendStaticFile(res, path.join(FRONTEND_DIR, 'index.html'));
    return;
  }

  if (pathname.startsWith('/api/')) {
    await handleApiRoute(req, res, pathname, parsedUrl);
    return;
  }

  const filePath = path.join(FRONTEND_DIR, pathname);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    sendStaticFile(res, filePath);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

async function handleApiRoute(req, res, pathname, parsedUrl) {
  const method = req.method;
  const segments = pathname.split('/').filter(Boolean);
  
  if (segments[1] === 'status') {
    const sinceVersion = parsedUrl.query.version ? parseInt(parsedUrl.query.version) : undefined;
    sendJson(res, { success: true, ...getAllStatus(sinceVersion) });
  } else if (segments[1] === 'parking') {
    await handleParkingRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'lock') {
    await handleLockRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'order') {
    await handleOrderRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'longterm') {
    await handleLongTermRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'shared') {
    await handleSharedRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'trajectory') {
    await handleTrajectoryRoutes(req, res, segments, parsedUrl);
  } else if (segments[1] === 'photos') {
    await handlePhotosRoutes(req, res, segments, parsedUrl);
  } else {
    sendJson(res, { success: false, error: 'Not Found' }, 404);
  }
}

async function handleParkingRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'spots' && method === 'GET') {
    if (segments[3]) {
      const spot = getSpotById(segments[3]);
      if (!spot) {
        sendJson(res, { success: false, error: '车位不存在' }, 404);
      } else {
        sendJson(res, { success: true, spot });
      }
    } else {
      sendJson(res, { success: true, spots: getAllSpots() });
    }
  } else if (segments[2] === 'check-availability' && method === 'POST') {
    const body = await parseBody(req);
    const result = canSpotBeReserved(body.spotId, body.userId);
    sendJson(res, { success: true, ...result });
  } else if (segments[2] === 'reserve' && method === 'POST') {
    const body = await parseBody(req);
    const { spotId, userId, duration } = body;
    if (!spotId || !userId) {
      sendJson(res, { success: false, error: '缺少必要参数' }, 400);
      return;
    }
    const reservation = createReservation(spotId, userId, duration || 60);
    if (!reservation) {
      sendJson(res, { success: false, error: '车位不可预约' }, 400);
    } else {
      sendJson(res, { success: true, reservation });
    }
  } else if (segments[2] === 'reservation' && method === 'GET' && segments[3]) {
    const reservation = getReservationById(segments[3]);
    if (!reservation) {
      sendJson(res, { success: false, error: '预约不存在' }, 404);
    } else {
      sendJson(res, { success: true, reservation });
    }
  } else if (segments[2] === 'reservation' && segments[4] === 'cancel' && method === 'POST') {
    const reservation = cancelReservation(segments[3]);
    if (!reservation) {
      sendJson(res, { success: false, error: '预约不存在' }, 404);
    } else {
      sendJson(res, { success: true, reservation });
    }
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handleLockRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'qrcode' && method === 'GET' && segments[3]) {
    const spot = getSpotById(segments[3]);
    if (!spot) {
      sendJson(res, { success: false, error: '车位不存在' }, 404);
      return;
    }
    const qrCode = generateQRCode(segments[3]);
    sendJson(res, { success: true, qrCode, spotId: segments[3] });
  } else if (segments[2] === 'scan' && method === 'POST') {
    const body = await parseBody(req);
    const { qrCode, userId, spotId, plateNumber } = body;
    if (!qrCode || !userId || !spotId) {
      sendJson(res, { success: false, error: '缺少必要参数' }, 400);
      return;
    }
    const result = lowerLock(spotId, qrCode, userId, plateNumber);
    sendJson(res, result);
  } else if (segments[2] === 'raise' && method === 'POST') {
    const body = await parseBody(req);
    const { spotId } = body;
    if (!spotId) {
      sendJson(res, { success: false, error: '缺少车位ID' }, 400);
      return;
    }
    const result = raiseLock(spotId);
    sendJson(res, result);
  } else if (segments[2] === 'departure' && method === 'POST') {
    const body = await parseBody(req);
    const { spotId } = body;
    if (!spotId) {
      sendJson(res, { success: false, error: '缺少车位ID' }, 400);
      return;
    }
    const result = simulateDeparture(spotId);
    sendJson(res, result);
  } else if (segments[2] === 'status' && method === 'GET' && segments[3]) {
    const result = getLockStatus(segments[3]);
    sendJson(res, result);
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handleOrderRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === undefined && method === 'GET') {
    sendJson(res, { success: true, orders: getAllOrders() });
  } else if (segments[2] === 'user' && method === 'GET' && segments[3]) {
    const orders = getOrdersByUserId(segments[3]);
    sendJson(res, { success: true, orders });
  } else if (segments[2] && method === 'GET') {
    const order = getOrderById(segments[2]);
    if (!order) {
      sendJson(res, { success: false, error: '订单不存在' }, 404);
    } else {
      sendJson(res, { success: true, order });
    }
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handleLongTermRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'contract' && method === 'POST') {
    const body = await parseBody(req);
    const { spotId, userId, period, autoRenewal } = body;
    if (!spotId || !userId || !period) {
      sendJson(res, { success: false, error: '缺少必要参数' }, 400);
      return;
    }
    const result = createLongTermContract(spotId, userId, period, autoRenewal !== false);
    sendJson(res, result);
  } else if (segments[2] === 'contract' && method === 'GET' && segments[3]) {
    const contract = getContractById(segments[3]);
    if (!contract) {
      sendJson(res, { success: false, error: '合同不存在' }, 404);
    } else {
      sendJson(res, { success: true, contract });
    }
  } else if (segments[2] === 'contract' && segments[4] === 'cancel' && method === 'POST') {
    const result = cancelContract(segments[3]);
    sendJson(res, result);
  } else if (segments[2] === 'contract' && segments[4] === 'renew' && method === 'POST') {
    const result = renewContract(segments[3]);
    sendJson(res, result);
  } else if (segments[2] === 'user' && method === 'GET' && segments[3]) {
    const contracts = getContractsByUserId(segments[3]);
    sendJson(res, { success: true, contracts });
  } else if (segments[2] === 'all' && method === 'GET') {
    sendJson(res, { success: true, contracts: getAllContracts() });
  } else if (segments[2] === 'periods' && method === 'GET') {
    sendJson(res, { success: true, periods: CONTRACT_PERIODS });
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handleSharedRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'register' && method === 'POST') {
    const body = await parseBody(req);
    const { spotId, ownerUserId, shareStartTime, shareEndTime, customRate } = body;
    if (!spotId || !ownerUserId) {
      sendJson(res, { success: false, error: '缺少必要参数' }, 400);
      return;
    }
    const result = registerSharedSpot(spotId, ownerUserId, shareStartTime, shareEndTime, customRate);
    sendJson(res, result);
  } else if (segments[2] === 'spot' && method === 'GET' && segments[3]) {
    const config = getSharedConfigBySpotId(segments[3]);
    if (!config) {
      sendJson(res, { success: false, error: '共享配置不存在' }, 404);
    } else {
      sendJson(res, { success: true, config });
    }
  } else if (segments[2] === 'spot' && segments[4] === 'update' && method === 'POST') {
    const body = await parseBody(req);
    const result = updateSharedConfig(segments[3], body);
    sendJson(res, result);
  } else if (segments[2] === 'owner' && method === 'GET' && segments[3]) {
    const configs = getSharedConfigsByOwner(segments[3]);
    const earnings = getEarningsByOwner(segments[3]);
    sendJson(res, { success: true, configs, earnings });
  } else if (segments[2] === 'summary' && method === 'GET' && segments[3]) {
    const summary = getSpotSharingSummary(segments[3]);
    if (!summary) {
      sendJson(res, { success: false, error: '车位不是共享车位' }, 404);
    } else {
      sendJson(res, { success: true, summary });
    }
  } else if (segments[2] === 'all' && method === 'GET') {
    sendJson(res, { success: true, configs: getAllSharedConfigs() });
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handleTrajectoryRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'user' && method === 'GET' && segments[3]) {
    const trajectories = getTrajectoriesByUserId(segments[3]);
    const sessions = getParkingSessions(segments[3]);
    const current = getCurrentParkingStatus(segments[3]);
    sendJson(res, { success: true, trajectories, sessions, current });
  } else if (segments[2] === 'spot' && method === 'GET' && segments[3]) {
    const trajectories = getTrajectoriesBySpotId(segments[3]);
    sendJson(res, { success: true, trajectories });
  } else if (segments[2] === 'sessions' && method === 'GET' && segments[3]) {
    const sessions = getParkingSessions(segments[3]);
    sendJson(res, { success: true, sessions });
  } else if (segments[2] === 'current' && method === 'GET' && segments[3]) {
    const current = getCurrentParkingStatus(segments[3]);
    sendJson(res, { success: true, current });
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

async function handlePhotosRoutes(req, res, segments, parsedUrl) {
  const method = req.method;
  
  if (segments[2] === 'spot' && method === 'GET' && segments[3]) {
    const photos = getPhotosBySpotId(segments[3]);
    const latest = getLatestPhotos(segments[3]);
    const history = getSpotPhotoHistory(segments[3]);
    sendJson(res, { success: true, photos, latest, history });
  } else if (segments[2] === 'plate' && method === 'GET' && segments[3]) {
    const photos = getPhotosByPlateNumber(decodeURIComponent(segments[3]));
    sendJson(res, { success: true, photos });
  } else if (segments[2] && method === 'GET' && segments[2].startsWith('PIC-')) {
    const photo = getPhotoById(segments[2]);
    if (!photo) {
      sendJson(res, { success: false, error: '照片不存在' }, 404);
    } else {
      sendJson(res, { success: true, photo });
    }
  } else {
    sendJson(res, { success: false, error: 'Method Not Allowed' }, 405);
  }
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`🚗 智能停车系统运行在 http://127.0.0.1:${PORT}`);
  console.log(`   常租车位: A1-1, A1-2`);
  console.log(`   共享车位: A3-4, A3-5`);
  console.log(`   普通车位: 其他车位`);
});
