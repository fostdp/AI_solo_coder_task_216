const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let longTermContracts = [];
let renewalInterval = null;

const { getSpotById, updateSpot, SPOT_TYPES, LONG_TERM_MONTHLY_FEE, LONG_TERM_QUARTERLY_FEE } = require('./parking');

const CONTRACT_PERIODS = {
  MONTHLY: 'monthly',
  QUARTERLY: 'quarterly'
};

const getContractPeriodDays = (period) => {
  switch (period) {
    case CONTRACT_PERIODS.MONTHLY:
      return 30;
    case CONTRACT_PERIODS.QUARTERLY:
      return 90;
    default:
      return 30;
  }
};

const getContractFee = (period) => {
  switch (period) {
    case CONTRACT_PERIODS.MONTHLY:
      return LONG_TERM_MONTHLY_FEE;
    case CONTRACT_PERIODS.QUARTERLY:
      return LONG_TERM_QUARTERLY_FEE;
    default:
      return LONG_TERM_MONTHLY_FEE;
  }
};

const createLongTermContract = (spotId, userId, period, autoRenewal = true) => {
  const spot = getSpotById(spotId);
  if (!spot) return { success: false, error: '车位不存在' };
  if (spot.type !== SPOT_TYPES.LONG_TERM) {
    return { success: false, error: '该车不是常租类型' };
  }
  if (spot.longTerm) {
    return { success: false, error: '该车位已被常租' };
  }
  
  const now = Date.now();
  const periodDays = getContractPeriodDays(period);
  const expiresAt = now + periodDays * 24 * 60 * 60 * 1000;
  const fee = getContractFee(period);
  
  const contract = {
    id: generateUUID(),
    spotId,
    userId,
    period,
    fee,
    startDate: now,
    expiresAt,
    autoRenewal,
    status: 'active',
    renewalCount: 0,
    totalPaid: fee,
    createdAt: now
  };
  
  longTermContracts.push(contract);
  
  updateSpot(spotId, {
    longTerm: {
      id: contract.id,
      userId,
      startDate: now,
      expiresAt,
      autoRenewal
    }
  });
  
  console.log(`[常租] 车位 ${spotId} 已分配给用户 ${userId}，有效期至 ${new Date(expiresAt).toLocaleDateString()}`);
  
  return { success: true, contract };
};

const getContractById = (id) => longTermContracts.find(c => c.id === id);

const getContractsByUserId = (userId) => longTermContracts.filter(c => c.userId === userId);

const getContractsBySpotId = (spotId) => longTermContracts.filter(c => c.spotId === spotId);

const getAllContracts = () => [...longTermContracts];

const cancelContract = (contractId) => {
  const contract = getContractById(contractId);
  if (!contract) return { success: false, error: '合同不存在' };
  
  contract.status = 'cancelled';
  contract.autoRenewal = false;
  
  updateSpot(contract.spotId, { longTerm: null });
  
  console.log(`[常租] 合同 ${contractId} 已取消`);
  
  return { success: true, contract };
};

const renewContract = (contractId) => {
  const contract = getContractById(contractId);
  if (!contract) return { success: false, error: '合同不存在' };
  if (contract.status !== 'active') {
    return { success: false, error: '合同已终止' };
  }
  
  const periodDays = getContractPeriodDays(contract.period);
  const renewalFee = getContractFee(contract.period);
  const newExpiresAt = contract.expiresAt + periodDays * 24 * 60 * 60 * 1000;
  
  contract.expiresAt = newExpiresAt;
  contract.renewalCount++;
  contract.totalPaid += renewalFee;
  
  updateSpot(contract.spotId, {
    longTerm: {
      ...getSpotById(contract.spotId).longTerm,
      expiresAt: newExpiresAt
    }
  });
  
  console.log(`[常租] 合同 ${contractId} 自动续费成功，续期 ${periodDays} 天，费用: ¥${renewalFee}`);
  
  return { success: true, contract, renewalFee };
};

const checkAutoRenewal = () => {
  const now = Date.now();
  const RENEWAL_THRESHOLD = 7 * 24 * 60 * 60 * 1000;
  
  longTermContracts.forEach(contract => {
    if (contract.status === 'active' && contract.autoRenewal) {
      const timeUntilExpiry = contract.expiresAt - now;
      if (timeUntilExpiry < RENEWAL_THRESHOLD && timeUntilExpiry > 0) {
        console.log(`[常租] 合同 ${contract.id} 将在 ${Math.ceil(timeUntilExpiry / (24 * 60 * 60 * 1000))} 天后过期，即将自动续费`);
      }
      
      if (timeUntilExpiry < 0) {
        renewContract(contract.id);
      }
    }
  });
};

const startAutoRenewalCheck = () => {
  if (renewalInterval) clearInterval(renewalInterval);
  renewalInterval = setInterval(checkAutoRenewal, 24 * 60 * 60 * 1000);
};

const stopAutoRenewalCheck = () => {
  if (renewalInterval) {
    clearInterval(renewalInterval);
    renewalInterval = null;
  }
};

const resetLongTermState = () => {
  longTermContracts = [];
};

module.exports = {
  createLongTermContract,
  getContractById,
  getContractsByUserId,
  getContractsBySpotId,
  getAllContracts,
  cancelContract,
  renewContract,
  checkAutoRenewal,
  startAutoRenewalCheck,
  stopAutoRenewalCheck,
  resetLongTermState,
  CONTRACT_PERIODS,
  LONG_TERM_MONTHLY_FEE,
  LONG_TERM_QUARTERLY_FEE
};
