const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

let photos = [];

const PLATE_PREFIXES = ['京A', '京B', '沪A', '粤A', '川A', '浙A', '苏A', '鲁A'];
const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const PLATE_NUMBERS = '0123456789';

const generateRandomPlate = () => {
  const prefix = PLATE_PREFIXES[Math.floor(Math.random() * PLATE_PREFIXES.length)];
  const letter1 = PLATE_LETTERS[Math.floor(Math.random() * PLATE_LETTERS.length)];
  let numbers = '';
  for (let i = 0; i < 4; i++) {
    numbers += PLATE_NUMBERS[Math.floor(Math.random() * PLATE_NUMBERS.length)];
  }
  const letter2 = PLATE_LETTERS[Math.floor(Math.random() * PLATE_LETTERS.length)];
  return `${prefix}${letter1}${numbers}${letter2}`;
};

const generatePhotoId = () => {
  return `PIC-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
};

const simulateCameraCapture = (spotId, type, plateNumber = null) => {
  const detectedPlate = plateNumber || generateRandomPlate();
  
  const photo = {
    id: generatePhotoId(),
    type,
    spotId,
    plateNumber: detectedPlate,
    confidence: (0.92 + Math.random() * 0.07).toFixed(3),
    cameraLocation: {
      spotId,
      angle: type === 'entry' ? 'front' : 'rear'
    },
    captureTime: Date.now(),
    imageUrl: `/api/photos/${generatePhotoId()}.jpg`,
    thumbnailUrl: `/api/photos/${generatePhotoId()}_thumb.jpg`,
    processingStatus: 'completed',
    ocrResult: {
      raw: detectedPlate,
      normalized: detectedPlate.replace(/[^\u4e00-\u9fa5A-Z0-9]/g, ''),
      isReadable: true
    },
    metadata: {
      resolution: '1920x1080',
      format: 'JPEG',
      fileSize: Math.floor(200000 + Math.random() * 300000),
      cameraModel: 'DS-2CD3T47WD-L',
      cameraIP: `192.168.1.${Math.floor(Math.random() * 254) + 1}`
    }
  };
  
  photos.push(photo);
  
  console.log(`[拍照] ${type === 'entry' ? '进场' : '出场'}照片: 车位 ${spotId}, 车牌: ${detectedPlate}, 置信度: ${photo.confidence}`);
  
  return photo;
};

const captureEntryPhoto = (spotId, plateNumber = null) => {
  return simulateCameraCapture(spotId, 'entry', plateNumber);
};

const captureExitPhoto = (spotId, plateNumber = null) => {
  return simulateCameraCapture(spotId, 'exit', plateNumber);
};

const getPhotosBySpotId = (spotId, limit = 20) => {
  return photos
    .filter(p => p.spotId === spotId)
    .sort((a, b) => b.captureTime - a.captureTime)
    .slice(0, limit);
};

const getPhotosByPlateNumber = (plateNumber, limit = 20) => {
  return photos
    .filter(p => p.plateNumber === plateNumber || 
                 p.ocrResult.normalized === plateNumber)
    .sort((a, b) => b.captureTime - a.captureTime)
    .slice(0, limit);
};

const getPhotosByType = (type, limit = 20) => {
  return photos
    .filter(p => p.type === type)
    .sort((a, b) => b.captureTime - a.captureTime)
    .slice(0, limit);
};

const getPhotosByTimeRange = (startTime, endTime, limit = 100) => {
  return photos
    .filter(p => p.captureTime >= startTime && p.captureTime <= endTime)
    .sort((a, b) => b.captureTime - a.captureTime)
    .slice(0, limit);
};

const getPhotoById = (id) => photos.find(p => p.id === id);

const getAllPhotos = (limit = 100) => {
  return [...photos]
    .sort((a, b) => b.captureTime - a.captureTime)
    .slice(0, limit);
};

const getLatestPhotos = (spotId, count = 4) => {
  const spotPhotos = getPhotosBySpotId(spotId, count * 2);
  const entryPhotos = spotPhotos.filter(p => p.type === 'entry').slice(0, count / 2);
  const exitPhotos = spotPhotos.filter(p => p.type === 'exit').slice(0, count / 2);
  return {
    entryPhotos,
    exitPhotos,
    latest: spotPhotos.slice(0, count)
  };
};

const verifyPlateMatch = (entryPhotoId, exitPhotoId) => {
  const entryPhoto = getPhotoById(entryPhotoId);
  const exitPhoto = getPhotoById(exitPhotoId);
  
  if (!entryPhoto || !exitPhoto) {
    return { match: false, reason: '照片不存在' };
  }
  
  const match = entryPhoto.ocrResult.normalized === exitPhoto.ocrResult.normalized;
  
  return {
    match,
    entryPlate: entryPhoto.ocrResult.normalized,
    exitPlate: exitPhoto.ocrResult.normalized,
    entryPhoto: { id: entryPhoto.id, time: entryPhoto.captureTime },
    exitPhoto: { id: exitPhoto.id, time: exitPhoto.captureTime }
  };
};

const getSpotPhotoHistory = (spotId) => {
  const spotPhotos = getPhotosBySpotId(spotId, 100);
  const sortedPhotos = [...spotPhotos].sort((a, b) => a.captureTime - b.captureTime);
  
  const history = [];
  let i = 0;
  
  while (i < sortedPhotos.length) {
    if (sortedPhotos[i].type === 'entry') {
      const entry = sortedPhotos[i];
      const exit = sortedPhotos.slice(i + 1).find(p => p.type === 'exit');
      
      const duration = exit 
        ? Math.max(1, exit.captureTime - entry.captureTime) 
        : Math.max(1, Date.now() - entry.captureTime);
      
      history.push({
        entry: entry,
        exit: exit || null,
        duration: duration,
        plateNumber: entry.ocrResult.normalized
      });
      
      if (exit) {
        i = sortedPhotos.indexOf(exit) + 1;
      } else {
        break;
      }
    } else {
      i++;
    }
  }
  
  return history;
};

const resetPhotosState = () => {
  photos = [];
};

module.exports = {
  captureEntryPhoto,
  captureExitPhoto,
  getPhotosBySpotId,
  getPhotosByPlateNumber,
  getPhotosByType,
  getPhotosByTimeRange,
  getPhotoById,
  getAllPhotos,
  getLatestPhotos,
  verifyPlateMatch,
  getSpotPhotoHistory,
  generateRandomPlate,
  resetPhotosState
};
