const API_BASE = '/api';

let currentSpot = null;
let activeOrders = {};
let timerIntervals = {};
let currentStateVersion = null;
let pollingInterval = null;
let pollingIntervalMs = 15000;
let pageVisible = true;

const getUserId = () => document.getElementById('userId').value;

const formatTime = (timestamp) => {
  const date = new Date(timestamp);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatDate = (timestamp) => {
  const date = new Date(timestamp);
  return date.toLocaleDateString('zh-CN');
};

const formatDuration = (ms) => {
  const minutes = Math.ceil(ms / (1000 * 60));
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}小时${mins}分钟` : `${hours}小时`;
};

const formatRemainingTime = (seconds) => {
  if (seconds <= 0) return '已过期';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const fetchStatus = async () => {
  if (!pageVisible) return;
  
  try {
    const url = currentStateVersion !== null 
      ? `${API_BASE}/status?version=${currentStateVersion}`
      : `${API_BASE}/status`;
      
    const response = await fetch(url);
    const data = await response.json();
    
    if (data.success) {
      if (data.hasChanges || data.spots) {
        currentStateVersion = data.version;
        if (data.spots) {
          renderSpots(data.spots);
          updateStats(data.spots);
        }
        if (data.orders) {
          renderOrders(data.orders);
        }
      }
    }
  } catch (error) {
    console.error('获取状态失败:', error);
  }
};

const renderSpots = (spots) => {
  const map = document.getElementById('parkingMap');
  map.innerHTML = '';
  
  spots.forEach(spot => {
    const div = document.createElement('div');
    let className = `spot ${spot.status}`;
    
    if (spot.type === 'long_term') {
      className += ' long-term';
      if (spot.longTerm) className += ' rented';
    } else if (spot.type === 'shared') {
      className += ' shared';
      if (spot.shared) className += ' active';
    }
    
    div.className = className;
    div.dataset.id = spot.id;
    
    let tag = '';
    if (spot.type === 'long_term') {
      tag = '<span class="spot-tag long-term">常租</span>';
    } else if (spot.type === 'shared') {
      tag = '<span class="spot-tag shared">共享</span>';
    }
    
    let extraInfo = '';
    if (spot.status === 'reserved' && spot.reservation && spot.reservation.remainingSeconds > 0) {
      extraInfo = `<span style="font-size:10px;margin-top:2px">${formatRemainingTime(spot.reservation.remainingSeconds)}</span>`;
    }
    
    div.innerHTML = `
      ${tag}
      <span class="spot-id">${spot.id}</span>
      <span class="spot-icon"></span>
      ${extraInfo}
    `;
    div.addEventListener('click', () => handleSpotClick(spot));
    map.appendChild(div);
  });
};

const updateStats = (spots) => {
  const available = spots.filter(s => s.status === 'available').length;
  const reserved = spots.filter(s => s.status === 'reserved').length;
  const occupied = spots.filter(s => s.status === 'occupied').length;
  
  document.getElementById('availableCount').textContent = available;
  document.getElementById('reservedCount').textContent = reserved;
  document.getElementById('occupiedCount').textContent = occupied;
};

const hideAllCards = () => {
  document.getElementById('actionSection').style.display = 'none';
  document.getElementById('reservationCard').style.display = 'none';
  document.getElementById('qrCard').style.display = 'none';
  document.getElementById('occupiedCard').style.display = 'none';
  document.getElementById('receiptCard').style.display = 'none';
  currentSpot = null;
};

const handleSpotClick = async (spot) => {
  currentSpot = spot;
  hideAllCards();
  document.getElementById('actionSection').style.display = 'block';
  
  const check = await checkSpotAvailability(spot.id, getUserId());
  if (!check.canReserve && spot.status === 'available') {
    alert(check.reason);
    hideAllCards();
    return;
  }
  
  if (spot.status === 'available') {
    showReservationCard(spot);
  } else if (spot.status === 'reserved') {
    if (spot.reservation && spot.reservation.remainingSeconds <= 0) {
      alert('该预约已过期，请重新预约');
      hideAllCards();
      fetchStatus();
      return;
    }
    showQRCard(spot);
  } else if (spot.status === 'occupied') {
    showOccupiedCard(spot);
  }
};

const checkSpotAvailability = async (spotId, userId) => {
  try {
    const response = await fetch(`${API_BASE}/parking/check-availability`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spotId, userId })
    });
    const data = await response.json();
    return data;
  } catch (error) {
    return { canReserve: true };
  }
};

const showReservationCard = (spot) => {
  document.getElementById('reserveSpotId').textContent = spot.id;
  document.getElementById('reservationCard').style.display = 'block';
  document.getElementById('reserveDuration').value = 60;
  document.getElementById('plateNumber').value = '';
};

const showQRCard = async (spot) => {
  document.getElementById('qrSpotId').textContent = spot.id;
  document.getElementById('qrCard').style.display = 'block';
  
  try {
    const response = await fetch(`${API_BASE}/lock/qrcode/${spot.id}`);
    const data = await response.json();
    if (data.success) {
      document.getElementById('qrCodeText').textContent = `QR: ${data.qrCode.substring(0, 20)}...`;
      document.getElementById('simulateScan').dataset.qrcode = data.qrCode;
    }
  } catch (error) {
    console.error('获取二维码失败:', error);
  }
};

const showOccupiedCard = (spot) => {
  if (spot.currentOrder) {
    const order = spot.currentOrder;
    document.getElementById('occupiedSpotId').textContent = spot.id;
    document.getElementById('orderId').textContent = order.id.substring(0, 8) + '...';
    document.getElementById('orderPlate').textContent = order.plateNumber || '-';
    document.getElementById('startTime').textContent = formatTime(order.startTime);
    
    activeOrders[spot.id] = order;
    startOrderTimer(spot.id);
  }
  document.getElementById('occupiedCard').style.display = 'block';
};

const startOrderTimer = (spotId) => {
  if (timerIntervals[spotId]) {
    clearInterval(timerIntervals[spotId]);
  }
  
  const updateTimer = () => {
    const order = activeOrders[spotId];
    if (!order) return;
    
    const elapsed = Date.now() - order.startTime;
    const minutes = Math.ceil(elapsed / (1000 * 60));
    const amount = (minutes * 0.1).toFixed(2);
    
    document.getElementById('elapsedTime').textContent = `${minutes}分钟`;
    document.getElementById('currentAmount').textContent = amount;
  };
  
  updateTimer();
  timerIntervals[spotId] = setInterval(updateTimer, 1000);
};

const stopOrderTimer = (spotId) => {
  if (timerIntervals[spotId]) {
    clearInterval(timerIntervals[spotId]);
    delete timerIntervals[spotId];
  }
  if (activeOrders[spotId]) {
    delete activeOrders[spotId];
  }
};

document.getElementById('confirmReserve').addEventListener('click', async () => {
  if (!currentSpot) return;
  
  const duration = parseInt(document.getElementById('reserveDuration').value);
  
  try {
    const response = await fetch(`${API_BASE}/parking/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spotId: currentSpot.id,
        userId: getUserId(),
        duration
      })
    });
    
    const data = await response.json();
    if (data.success) {
      alert(`预约成功！\n车位: ${currentSpot.id}\n请在30分钟内到达并扫码降锁`);
      hideAllCards();
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`预约失败: ${data.error}`);
    }
  } catch (error) {
    console.error('预约失败:', error);
    alert('预约失败，请稍后重试');
  }
});

document.getElementById('cancelReserve').addEventListener('click', hideAllCards);

document.getElementById('simulateScan').addEventListener('click', async () => {
  if (!currentSpot) return;
  
  const qrCode = document.getElementById('simulateScan').dataset.qrcode;
  const plateNumber = document.getElementById('plateNumber').value || null;
  
  try {
    const response = await fetch(`${API_BASE}/lock/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spotId: currentSpot.id,
        qrCode,
        userId: getUserId(),
        plateNumber
      })
    });
    
    const data = await response.json();
    if (data.success) {
      alert('✅ 地锁已降下！\n请驶入车位');
      hideAllCards();
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`扫码失败: ${data.error}`);
      if (data.error && data.error.includes('过期')) {
        fetchStatus();
      }
    }
  } catch (error) {
    console.error('扫码失败:', error);
    alert('扫码失败，请稍后重试');
  }
});

document.getElementById('closeQR').addEventListener('click', hideAllCards);

document.getElementById('simulateDeparture').addEventListener('click', async () => {
  if (!currentSpot) return;
  
  if (!confirm('确认模拟车辆驶离？\n地锁将升起并结算费用。')) {
    return;
  }
  
  try {
    const response = await fetch(`${API_BASE}/lock/departure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spotId: currentSpot.id })
    });
    
    const data = await response.json();
    if (data.success) {
      stopOrderTimer(currentSpot.id);
      showReceipt(data.order);
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`操作失败: ${data.error}`);
    }
  } catch (error) {
    console.error('操作失败:', error);
    alert('操作失败，请稍后重试');
  }
});

const showReceipt = (order) => {
  hideAllCards();
  document.getElementById('actionSection').style.display = 'block';
  
  document.getElementById('receiptSpotId').textContent = order.spotId;
  document.getElementById('receiptPlate').textContent = order.plateNumber || '-';
  document.getElementById('receiptStartTime').textContent = formatTime(order.startTime);
  document.getElementById('receiptEndTime').textContent = formatTime(order.endTime);
  document.getElementById('receiptDuration').textContent = formatDuration(order.endTime - order.startTime);
  document.getElementById('receiptAmount').textContent = order.amount;
  
  document.getElementById('receiptCard').style.display = 'block';
};

document.getElementById('closeReceipt').addEventListener('click', hideAllCards);

const renderOrders = (orders) => {
  const list = document.getElementById('orderList');
  
  if (orders.length === 0) {
    list.innerHTML = '<p class="empty-message">暂无订单记录</p>';
    return;
  }
  
  list.innerHTML = '';
  const sortedOrders = [...orders].sort((a, b) => b.startTime - a.startTime);
  
  sortedOrders.forEach(order => {
    const div = document.createElement('div');
    div.className = `order-item ${order.status}`;
    
    const statusText = order.status === 'active' ? '进行中' : '已完成';
    const duration = order.endTime 
      ? formatDuration(order.endTime - order.startTime)
      : formatDuration(Date.now() - order.startTime);
    const amount = order.amount || (Math.ceil((Date.now() - order.startTime) / (1000 * 60)) * 0.1).toFixed(2);
    
    div.innerHTML = `
      <div class="order-item-header">
        <span class="order-item-spot">车位 ${order.spotId}</span>
        <span class="order-item-status ${order.status}">${statusText}</span>
      </div>
      <div class="order-item-details">
        <span>车牌: ${order.plateNumber || '-'}</span>
        <span>开始: ${formatTime(order.startTime)}</span>
        <span>时长: ${duration}</span>
        <span>费用: ¥${amount}</span>
      </div>
    `;
    list.appendChild(div);
  });
};

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    
    btn.classList.add('active');
    document.getElementById(`${btn.dataset.tab}-tab`).classList.add('active');
    
    if (btn.dataset.tab === 'longterm') {
      loadLongtermContracts();
    } else if (btn.dataset.tab === 'shared') {
      loadSharedConfigs();
    } else if (btn.dataset.tab === 'trajectory') {
      loadTrajectory();
    }
  });
});

document.querySelectorAll('.tab-horizontal').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-horizontal').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    const subtabName = btn.dataset.subtab;
    document.querySelectorAll('.subtab-content').forEach(c => c.style.display = 'none');
    document.getElementById(`${subtabName}-content`).style.display = 'block';
  });
});

const loadLongtermContracts = async () => {
  try {
    const response = await fetch(`${API_BASE}/longterm/user/${getUserId()}`);
    const data = await response.json();
    const container = document.getElementById('longtermContracts');
    
    if (!data.success || data.contracts.length === 0) {
      container.innerHTML = '<p class="empty-message">暂无常租合同</p>';
      return;
    }
    
    container.innerHTML = '';
    data.contracts.forEach(contract => {
      const div = document.createElement('div');
      div.className = 'contract-card';
      
      const periodText = contract.period === 'monthly' ? '按月' : '按季';
      const statusText = contract.status === 'active' ? '生效中' : contract.status;
      
      div.innerHTML = `
        <div class="contract-spot">${contract.spotId}</div>
        <div class="contract-meta">
          <span>${periodText} | ¥${contract.fee}</span>
          <span>剩余${contract.remainingDays || '?'}天</span>
        </div>
        <div class="contract-status">${statusText}${contract.autoRenewal ? ' | 自动续费' : ''}</div>
        <div class="button-group mt-15">
          <button class="btn btn-secondary" onclick="renewContract('${contract.id}')">手动续费</button>
          <button class="btn btn-secondary" onclick="cancelContract('${contract.id}')">取消合同</button>
        </div>
      `;
      container.appendChild(div);
    });
  } catch (error) {
    console.error('加载常租合同失败:', error);
  }
};

document.getElementById('createLongterm').addEventListener('click', async () => {
  const spotId = document.getElementById('longtermSpot').value;
  const period = document.getElementById('longtermPeriod').value;
  const autoRenewal = document.getElementById('autoRenewal').checked;
  
  try {
    const response = await fetch(`${API_BASE}/longterm/contract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spotId,
        userId: getUserId(),
        period,
        autoRenewal
      })
    });
    
    const data = await response.json();
    if (data.success) {
      alert(`租赁成功！\n车位: ${spotId}\n费用: ¥${data.contract.fee}`);
      loadLongtermContracts();
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`租赁失败: ${data.error}`);
    }
  } catch (error) {
    console.error('创建合同失败:', error);
    alert('创建合同失败，请稍后重试');
  }
});

window.renewContract = async (contractId) => {
  if (!confirm('确认手动续费？')) return;
  
  try {
    const response = await fetch(`${API_BASE}/longterm/contract/${contractId}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    
    const data = await response.json();
    if (data.success) {
      alert(`续费成功！费用: ¥${data.renewalFee}`);
      loadLongtermContracts();
    } else {
      alert(`续费失败: ${data.error}`);
    }
  } catch (error) {
    alert('续费失败');
  }
};

window.cancelContract = async (contractId) => {
  if (!confirm('确认取消合同？这将无法恢复。')) return;
  
  try {
    const response = await fetch(`${API_BASE}/longterm/contract/${contractId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    
    const data = await response.json();
    if (data.success) {
      alert('合同已取消');
      loadLongtermContracts();
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`取消失败: ${data.error}`);
    }
  } catch (error) {
    alert('取消失败');
  }
};

const loadSharedConfigs = async () => {
  try {
    const response = await fetch(`${API_BASE}/shared/owner/${getUserId()}`);
    const data = await response.json();
    const container = document.getElementById('sharedConfigs');
    
    if (!data.success || data.configs.length === 0) {
      container.innerHTML = '<p class="empty-message">暂无共享车位配置</p>';
      document.getElementById('sharedEarnings').style.display = 'none';
      return;
    }
    
    container.innerHTML = '';
    let totalEarnings = 0;
    let platformShare = 0;
    let ownerShare = 0;
    
    data.configs.forEach(config => {
      const div = document.createElement('div');
      div.className = 'shared-card';
      
      div.innerHTML = `
        <div class="contract-spot">${config.spotId}</div>
        <div class="contract-meta">
          <span>${config.shareStartTime} - ${config.shareEndTime}</span>
          <span>¥${config.ratePerMinute}/分钟</span>
        </div>
        <div class="contract-status">${config.isActive ? '共享中' : '已停用'} | 使用${config.usageCount}次</div>
        <div class="earnings-row">
          <div class="earnings-item">
            <div class="earnings-amount">¥${config.totalEarnings}</div>
            <div class="earnings-label">总收入</div>
          </div>
          <div class="earnings-item">
            <div class="earnings-amount">¥${config.ownerEarnings}</div>
            <div class="earnings-label">您的收益 (80%)</div>
          </div>
          <div class="earnings-item">
            <div class="earnings-amount">¥${config.platformEarnings}</div>
            <div class="earnings-label">平台分成 (20%)</div>
          </div>
        </div>
      `;
      container.appendChild(div);
      
      totalEarnings += config.totalEarnings;
      platformShare += config.platformEarnings;
      ownerShare += config.ownerEarnings;
    });
    
    document.getElementById('sharedEarnings').style.display = 'block';
    document.getElementById('earningsSummary').innerHTML = `
      <div class="earnings-row">
        <div class="earnings-item">
          <div class="earnings-amount">¥${totalEarnings.toFixed(2)}</div>
          <div class="earnings-label">总收益</div>
        </div>
        <div class="earnings-item">
          <div class="earnings-amount">¥${ownerShare.toFixed(2)}</div>
          <div class="earnings-label">您应得</div>
        </div>
        <div class="earnings-item">
          <div class="earnings-amount">¥${platformShare.toFixed(2)}</div>
          <div class="earnings-label">平台分成</div>
        </div>
      </div>
    `;
  } catch (error) {
    console.error('加载共享配置失败:', error);
  }
};

document.getElementById('registerShared').addEventListener('click', async () => {
  const spotId = document.getElementById('sharedSpot').value;
  const shareStartTime = document.getElementById('shareStartTime').value;
  const shareEndTime = document.getElementById('shareEndTime').value;
  const customRate = parseFloat(document.getElementById('shareRate').value);
  
  try {
    const response = await fetch(`${API_BASE}/shared/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spotId,
        ownerUserId: getUserId(),
        shareStartTime,
        shareEndTime,
        customRate
      })
    });
    
    const data = await response.json();
    if (data.success) {
      alert(`共享配置成功！\n车位: ${spotId}\n时段: ${shareStartTime} - ${shareEndTime}`);
      loadSharedConfigs();
      currentStateVersion = null;
      fetchStatus();
    } else {
      alert(`配置失败: ${data.error}`);
    }
  } catch (error) {
    console.error('配置共享失败:', error);
    alert('配置失败，请稍后重试');
  }
});

const loadTrajectory = async () => {
  try {
    const response = await fetch(`${API_BASE}/trajectory/user/${getUserId()}`);
    const data = await response.json();
    
    if (!data.success) return;
    
    if (data.sessions && data.sessions.length > 0) {
      const list = document.getElementById('sessionsList');
      list.innerHTML = '';
      data.sessions.forEach(session => {
        const div = document.createElement('div');
        div.className = 'session-card';
        div.innerHTML = `
          <div class="session-header">
            <span class="session-spot">${session.spotId}</span>
            <span class="session-fee">¥${session.fee}</span>
          </div>
          <div class="session-details">
            <span>进入: ${formatTime(session.entryTime)}</span>
            <span>驶出: ${formatTime(session.exitTime)}</span>
            <span>时长: ${formatDuration(session.duration)}</span>
          </div>
        `;
        list.appendChild(div);
      });
    }
    
    if (data.current && data.current.length > 0) {
      const list = document.getElementById('currentParking');
      list.innerHTML = '';
      data.current.forEach(curr => {
        const div = document.createElement('div');
        div.className = 'session-card';
        div.innerHTML = `
          <div class="session-header">
            <span class="session-spot">${curr.spotId}</span>
            <span class="session-fee">进行中</span>
          </div>
          <div class="session-details">
            <span>进入: ${formatTime(curr.entryTime)}</span>
            <span>已停: ${formatDuration(curr.parkedDuration)}</span>
          </div>
        `;
        list.appendChild(div);
      });
    }
    
    if (data.trajectories && data.trajectories.length > 0) {
      const list = document.getElementById('trajectoryList');
      list.innerHTML = '';
      data.trajectories.forEach(traj => {
        const div = document.createElement('div');
        div.className = 'trajectory-item';
        
        const isEntry = traj.type === 'entry';
        div.innerHTML = `
          <div class="trajectory-icon ${traj.type}">${isEntry ? '↗' : '↘'}</div>
          <div class="trajectory-content">
            <div class="trajectory-title">
              ${isEntry ? '驶入' : '驶出'} ${traj.spotId}
              <span class="plate-number">${traj.plateNumber}</span>
            </div>
            <div class="trajectory-meta">
              ${formatTime(traj.timestamp)} | 闸口: ${traj.location.entryGate || traj.location.exitGate}
            </div>
          </div>
        `;
        list.appendChild(div);
      });
    }
  } catch (error) {
    console.error('加载轨迹失败:', error);
  }
};

document.getElementById('queryPhotos').addEventListener('click', async () => {
  const spotId = document.getElementById('photoSpotQuery').value.trim();
  if (!spotId) {
    alert('请输入车位号');
    return;
  }
  
  try {
    const response = await fetch(`${API_BASE}/photos/spot/${spotId}`);
    const data = await response.json();
    const container = document.getElementById('photosResult');
    
    if (!data.success || !data.photos || data.photos.length === 0) {
      container.innerHTML = '<p class="empty-message">该车位暂无照片记录</p>';
      return;
    }
    
    container.innerHTML = '';
    
    if (data.history && data.history.length > 0) {
      const historyDiv = document.createElement('div');
      historyDiv.innerHTML = '<h4>📋 停车历史</h4>';
      data.history.forEach(h => {
        const div = document.createElement('div');
        div.className = 'session-card';
        div.innerHTML = `
          <div class="session-header">
            <span class="session-spot">${spotId}</span>
            <span class="plate-number">${h.plateNumber}</span>
          </div>
          <div class="session-details">
            <span>进入: ${formatTime(h.entry.time)}</span>
            ${h.exit ? `<span>驶出: ${formatTime(h.exit.time)}</span>` : ''}
            <span>时长: ${formatDuration(h.duration)}</span>
          </div>
        `;
        historyDiv.appendChild(div);
      });
      container.appendChild(historyDiv);
    }
    
    const galleryDiv = document.createElement('div');
    galleryDiv.className = 'photo-gallery';
    data.photos.forEach(photo => {
      const div = document.createElement('div');
      div.className = 'photo-item';
      div.innerHTML = `
        <span class="photo-type ${photo.type}">${photo.type === 'entry' ? '进场' : '出场'}</span>
        <div class="photo-placeholder">📸</div>
        <div class="plate-number">${photo.plateNumber}</div>
        <div class="photo-meta">
          置信度: ${(photo.confidence * 100).toFixed(1)}%<br>
          ${formatTime(photo.captureTime)}
        </div>
      `;
      galleryDiv.appendChild(div);
    });
    container.appendChild(galleryDiv);
  } catch (error) {
    console.error('查询照片失败:', error);
    alert('查询失败，请稍后重试');
  }
});

document.addEventListener('visibilitychange', () => {
  pageVisible = !document.hidden;
  if (pageVisible) {
    currentStateVersion = null;
    fetchStatus();
  }
});

const startPolling = () => {
  if (pollingInterval) {
    clearInterval(pollingInterval);
  }
  pollingInterval = setInterval(fetchStatus, pollingIntervalMs);
};

const init = () => {
  fetchStatus();
  startPolling();
};

init();
