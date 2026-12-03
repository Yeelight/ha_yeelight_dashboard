/**
 * 模型注册表：目录 key → 3D 零件。
 *
 * 查找顺序：智能件（device-models）→ 家族模型（本文件的 buildFamilyParts）→ 早期独立 builder（furniture-models）。
 * 任何目录 key 都应在这里找到归宿；`tests/floorplan-model-catalog.test.ts` 会守住"除 other 外不得退化为单零件"。
 */
import {
  type ModelSize,
  type Part,
  box,
  cyl,
  rugModel,
  tableModel,
  buildFurnitureParts,
  bedModel,
  sofaModel,
  chairModel,
  cabinetModel,
  washerModel,
  genericModel
} from "./furniture-models";
import { buildDeviceParts, panelBase, sensorShell, leggedTableModel } from "./device-models";
import {
  roundTable,
  barTable,
  workbenchModel,
  reclinerModel,
  chaiseModel,
  beanbagModel,
  rockingChairModel,
  barStoolModel,
  ottomanModel,
  officeChairModel,
  tatamiModel,
  mattressModel,
  shelfModel,
  wallShelfModel,
  drawerUnitModel,
  displayCabinetModel,
  shoeBenchModel,
  coatRackModel,
  storageBoxModel,
  soundbarModel,
  speakerTowerModel,
  subwooferModel,
  receiverModel,
  turntableModel,
  gameConsoleModel,
  projectorScreenModel,
  kitchenSinkModel,
  chestFreezerModel,
  ovenModel,
  coffeeMachineModel,
  kettleModel,
  toasterModel,
  riceCookerModel,
  airFryerModel,
  waterDispenserModel,
  kitchenCartModel,
  dishRackModel,
  barCounterModel,
  vacuumDockModel,
  towerFanModel,
  stickVacuumModel,
  purifierBoxModel,
  urinalModel,
  mirrorCabinetModel,
  towelRackModel,
  towelWarmerModel,
  scaleModel,
  bathroomHeaterModel,
  monitorModel,
  laptopModel,
  computerTowerModel,
  printerModel,
  shredderModel,
  whiteboardModel,
  photoWallModel,
  tapestryModel,
  sculptureModel,
  candleModel,
  diffuserModel,
  bowlModel,
  photoFrameModel,
  bookStackModel,
  cushionModel,
  laundryBasketModel,
  clothesRackModel,
  ironingBoardModel,
  trashBinModel,
  recycleBinModel,
  broomModel,
  sewingMachineModel,
  stepLadderModel,
} from "./model-families";
import {
  treeModel,
  smallPlantModel,
  bonsaiModel,
  succulentModel,
  hangingPlantModel,
  plantStandModel,
  flowerBoxModel,
  planterModel,
  shrubModel,
  hedgeModel,
  palmModel,
  lawnModel,
  flowerbedModel,
  outdoorTreeModel,
  loungerModel,
  umbrellaModel,
  bbqModel,
  firePitModel,
  pergolaModel,
  deckModel,
  fenceModel,
  mailboxModel,
  hoseReelModel,
  rainBarrelModel,
  poolModel,
  hotTubModel,
  awningModel,
  shedModel,
  carModel,
  bicycleModel,
  motorbikeModel,
  sprinklerModel,
} from "./outdoor-models";
import {
  stairsModel,
  spiralStairsModel,
  railingModel,
  columnModel,
  partitionModel,
  screenDividerModel,
  archModel,
  fireplaceModel,
  stepsModel,
  changingTableModel,
  highChairModel,
  studyDeskModel,
  toyBoxModel,
  rockingHorseModel,
  swingModel,
  slideModel,
  trampolineModel,
  sandboxModel,
  playhouseModel,
  treadmillModel,
  exerciseBikeModel,
  ellipticalModel,
  rowingMachineModel,
  weightRackModel,
  dumbbellRackModel,
  kettlebellModel,
  pullUpBarModel,
  punchingBagModel,
  massageChairModel,
  petBedModel,
  petBowlModel,
  catTreeModel,
  petCrateModel,
  litterBoxModel,
  aquariumModel,
  terrariumModel,
  birdCageModel,
  dogHouseModel,
  petGateModel,
} from "./structure-models";
import {
  boilerModel,
  radiatorModel,
  electricHeaterModel,
  oilHeaterModel,
  heatPumpModel,
  ventilationModel,
  exhaustFanModel,
  fanCoilModel,
  waterSoftenerModel,
  bufferTankModel,
  solarPanelModel,
  inverterModel,
  homeBatteryModel,
  wallboxModel,
  meterModel,
  distributionBoxModel,
  thermostatModel,
  intercomModel,
  alarmPanelModel,
  sirenModel,
  blindModel,
  shutterModel,
  curtainBotModel,
  garageOpenerModel,
  smartPlugModel,
  valveModel,
  irHubModel,
  smartSpeakerModel,
  smartDisplayModel,
  petFeederModel,
  scentDiffuserModel,
  robotMowerModel,
  wifiApModel,
  nasModel,
  serverRackModel,
  upsModel,
  energyMonitorModel,
  irrigationControllerModel,
} from "./infra-models";

/** 淋浴间：底盘 + 三面玻璃 + 顶喷。目录里给的是 0.9×0.9 的占地，高度按 2m 玻璃围栏建。 */
function showerModel({ width, depth }: ModelSize): Part[] {
  const h = 2.0;
  const t = 0.012;
  return [
    { geometry: box(width, 0.04, depth), position: [0, 0.02, 0], slot: "accent" },
    { geometry: box(width, h, t), position: [0, h / 2 + 0.04, -depth / 2 + t / 2], slot: "glass" },
    { geometry: box(t, h, depth), position: [-width / 2 + t / 2, h / 2 + 0.04, 0], slot: "glass" },
    { geometry: box(t, h, depth), position: [width / 2 - t / 2, h / 2 + 0.04, 0], slot: "glass" },
    { geometry: box(width * 0.6, 0.02, 0.03), position: [0, 0.04 + h, -depth / 2 + 0.03], slot: "accent" },
    { geometry: cyl(0.012, 0.3, 8), position: [0, 0.04 + h + 0.15, -depth / 2 + 0.03], slot: "metal" },
    { geometry: cyl(0.09, 0.015, 18), position: [0, 0.04 + h - 0.02, -depth / 2 + 0.12], slot: "metal" },
  ];
}

/** 书架音箱：箱体 + 低音/高音两只单元面。单看就是一个盒子的音箱在 3D 里立不住。 */
function bookshelfSpeakerModel({ width, depth, height }: ModelSize): Part[] {
  const r = Math.min(width, height) * 0.3;
  return [
    { geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" },
    { geometry: cyl(r, 0.012, 18), position: [0, height * 0.32, depth / 2 + 0.004], rotationX: Math.PI / 2, slot: "accent" },
    { geometry: cyl(r * 0.45, 0.012, 14), position: [0, height * 0.74, depth / 2 + 0.004], rotationX: Math.PI / 2, slot: "accent" }
  ];
}

/**
 * 家族分派表：目录里新增的 key 按结构骨架落到对应家族。
 * 返回 null 表示这个 key 不归家族管，交给早期独立 builder。
 */
export function buildFamilyParts(type: string, size: ModelSize): Part[] | null {
  switch (type) {
    // ── 智能件（补 HA 域覆盖）──
    case "smart-switch-2":
      return panelBase(size, 2, false);
    case "emergency-button":
      return panelBase(size, 1, false).map((p) => (p.slot === "soft" ? { ...p, slot: "accent" as const } : p));
    case "thermostat":
      return thermostatModel(size);
    case "intercom":
      return intercomModel(size);
    case "alarm-panel":
      return alarmPanelModel(size);
    case "siren":
      return sirenModel(size);
    case "vibration-sensor":
      return sensorShell(size, false, "accent");
    case "co2-sensor":
    case "air-sensor":
      return sensorShell(size, false, "glass");
    case "curtain-bot":
      return curtainBotModel(size);
    case "blind":
      return blindModel(size);
    case "shutter":
      return shutterModel(size);
    case "garage-opener":
      return garageOpenerModel(size);
    case "smart-plug":
      return smartPlugModel(size);
    case "water-valve":
    case "gas-valve":
      return valveModel(size);
    case "ir-hub":
      return irHubModel(size);
    case "smart-speaker":
      return smartSpeakerModel(size);
    case "smart-display":
      return smartDisplayModel(size);
    case "pet-feeder":
      return petFeederModel(size);
    case "scent-diffuser":
      return scentDiffuserModel(size);
    case "robot-mower":
      return robotMowerModel(size);
    case "wifi-ap":
      return wifiApModel(size);
    case "nas":
      return nasModel(size);
    case "server-rack":
      return serverRackModel(size);
    case "ups":
      return upsModel(size);
    case "energy-monitor":
      return energyMonitorModel(size);
    case "irrigation-controller":
      return irrigationControllerModel(size);

    // ── 从设备库挪过来的家具 ──
    case "bench":
      return leggedTableModel(size, "soft");
    case "dining-cabinet":
    case "entry-cabinet":
    case "kitchen-cabinet":
    case "bathroom-cabinet":
    case "wall-cabinet":
      return cabinetModel(size, 3, false);
    case "wine-cabinet":
      return displayCabinetModel(size);
    case "dryer":
      return washerModel(size);
    case "speaker":
      return bookshelfSpeakerModel(size);

    // ── 座椅 ──
    case "loveseat":
    case "day-bed":
    case "outdoor-sofa":
      return sofaModel(size, false);
    case "recliner":
      return reclinerModel(size);
    case "chaise":
      return chaiseModel(size);
    case "beanbag":
      return beanbagModel(size);
    case "folding-chair":
    case "kids-chair":
    case "patio-chair":
      return chairModel(size, true);
    case "rocking-chair":
      return rockingChairModel(size);
    case "bar-stool":
      return barStoolModel(size);
    case "ottoman":
      return ottomanModel(size);

    // ── 睡卧 ──
    case "bed-double":
      return bedModel(size, false);
    case "folding-bed":
    case "kids-bed":
      return bedModel(size, true);
    case "tatami-bed":
      return tatamiModel(size);
    case "mattress":
      return mattressModel(size);

    // ── 桌台 ──
    case "round-table":
      return roundTable(size);
    case "bar-table":
      return barTable(size);
    case "workbench":
      return workbenchModel(size);
    case "sofa-table":
    case "console-table":
    case "meeting-table":
    case "patio-table":
      return tableModel(size);

    // ── 收纳 ──
    case "sideboard":
      return cabinetModel(size, 3, false);
    case "display-cabinet":
      return displayCabinetModel(size);
    case "tall-cabinet":
    case "wardrobe-sliding":
    case "locker":
      return cabinetModel(size, 2, true);
    case "shelf":
    case "ladder-shelf":
    case "corner-shelf":
      return shelfModel(size, 4);
    case "shoe-rack":
      return shelfModel(size, 3);
    case "wall-shelf":
      return wallShelfModel(size);
    case "drawer-unit":
      return drawerUnitModel(size, 3);
    case "filing-cabinet":
      return drawerUnitModel(size, 2);
    case "shoe-bench":
      return shoeBenchModel(size);
    case "coat-rack":
      return coatRackModel(size);
    case "storage-box":
    case "trunk":
      return storageBoxModel(size);

    // ── 视听 ──
    case "soundbar":
      return soundbarModel(size);
    case "speaker-tower":
      return speakerTowerModel(size);
    case "subwoofer":
      return subwooferModel(size);
    case "receiver":
      return receiverModel(size);
    case "turntable":
      return turntableModel(size);
    case "game-console":
      return gameConsoleModel(size);
    case "projector-screen":
      return projectorScreenModel(size);

    // ── 厨房 ──
    case "kitchen-tall":
      return cabinetModel(size, 2, true);
    case "bar-counter":
      return barCounterModel(size);
    case "kitchen-sink":
      return kitchenSinkModel(size);
    case "chest-freezer":
      return chestFreezerModel(size);
    case "oven":
      return ovenModel(size);
    case "coffee-machine":
      return coffeeMachineModel(size);
    case "kettle":
      return kettleModel(size);
    case "toaster":
      return toasterModel(size);
    case "rice-cooker":
      return riceCookerModel(size);
    case "air-fryer":
      return airFryerModel(size);
    case "water-dispenser":
      return waterDispenserModel(size);
    case "kitchen-cart":
      return kitchenCartModel(size);
    case "dish-rack":
      return dishRackModel(size);

    // ── 家电 ──
    case "vacuum-dock":
      return vacuumDockModel(size);
    case "dehumidifier":
    case "water-purifier":
      return purifierBoxModel(size);
    case "tower-fan":
      return towerFanModel(size);

    // ── 卫浴 ──
    case "shower":
      return showerModel(size);
    case "urinal":
      return urinalModel(size);
    case "mirror-cabinet":
    case "medicine-cabinet":
      return mirrorCabinetModel(size);
    case "towel-rack":
      return towelRackModel(size);
    case "towel-warmer":
      return towelWarmerModel(size);
    case "scale":
      return scaleModel(size);
    case "bath-mat":
    case "play-mat":
    case "yoga-mat":
      return rugModel(size);
    case "bathroom-heater":
      return bathroomHeaterModel(size);

    // ── 暖通 ──
    case "boiler":
      return boilerModel(size);
    case "radiator":
      return radiatorModel(size);
    case "electric-heater":
      return electricHeaterModel(size);
    case "oil-heater":
      return oilHeaterModel(size);
    case "heat-pump":
      return heatPumpModel(size, true);
    case "ac-outdoor":
      return heatPumpModel(size, false);
    case "ventilation":
      return ventilationModel(size);
    case "exhaust-fan":
      return exhaustFanModel(size);
    case "fan-coil":
      return fanCoilModel(size);
    case "water-softener":
      return waterSoftenerModel(size);
    case "buffer-tank":
      return bufferTankModel(size);

    // ── 能源 ──
    case "solar-panel":
      return solarPanelModel(size);
    case "inverter":
      return inverterModel(size);
    case "home-battery":
      return homeBatteryModel(size);
    case "wallbox":
      return wallboxModel(size);
    case "energy-meter":
      return meterModel(size);
    case "distribution-box":
      return distributionBoxModel(size);

    // ── 办公 ──
    case "office-chair":
      return officeChairModel(size);
    case "monitor":
      return monitorModel(size);
    case "laptop":
      return laptopModel(size);
    case "computer-tower":
      return computerTowerModel(size);
    case "printer":
      return printerModel(size);
    case "shredder":
      return shredderModel(size);
    case "whiteboard":
      return whiteboardModel(size);

    // ── 装饰 ──
    case "photo-wall":
      return photoWallModel(size);
    case "tapestry":
      return tapestryModel(size);
    case "sculpture":
      return sculptureModel(size);
    case "candle":
      return candleModel(size);
    case "diffuser":
      return diffuserModel(size);
    case "decorative-bowl":
      return bowlModel(size);
    case "photo-frame":
      return photoFrameModel(size);
    case "book-stack":
      return bookStackModel(size);
    case "cushion":
      return cushionModel(size);

    // ── 绿植 ──
    case "tree":
      return treeModel(size);
    case "small-plant":
      return smallPlantModel(size);
    case "bonsai":
      return bonsaiModel(size);
    case "succulent":
      return succulentModel(size);
    case "hanging-plant":
      return hangingPlantModel(size);
    case "plant-stand":
      return plantStandModel(size);
    case "flower-box":
      return flowerBoxModel(size);
    case "planter":
      return planterModel(size);

    // ── 家务 ──
    case "laundry-basket":
      return laundryBasketModel(size);
    case "clothes-rack":
      return clothesRackModel(size, 5);
    case "drying-rack":
      return clothesRackModel(size, 8);
    case "ironing-board":
      return ironingBoardModel(size);
    case "trash-bin":
      return trashBinModel(size);
    case "recycle-bin":
      return recycleBinModel(size);
    case "broom":
      return broomModel(size, false);
    case "mop":
      return broomModel(size, true);
    case "handheld-vacuum":
      return stickVacuumModel(size);
    case "sewing-machine":
      return sewingMachineModel(size);
    case "step-ladder":
      return stepLadderModel(size);

    // ── 户外 ──
    case "outdoor-tree":
      return outdoorTreeModel(size);
    case "shrub":
      return shrubModel(size);
    case "hedge":
      return hedgeModel(size);
    case "palm":
      return palmModel(size);
    case "lawn":
      return lawnModel(size);
    case "flowerbed":
      return flowerbedModel(size);
    case "car":
      return carModel(size);
    case "bicycle":
      return bicycleModel(size);
    case "motorbike":
      return motorbikeModel(size, false);
    case "scooter":
      return motorbikeModel(size, true);
    case "bbq":
      return bbqModel(size);
    case "fire-pit":
      return firePitModel(size);
    case "sun-lounger":
      return loungerModel(size);
    case "patio-umbrella":
      return umbrellaModel(size);
    case "pergola":
      return pergolaModel(size);
    case "deck":
      return deckModel(size);
    case "fence":
      return fenceModel(size, false);
    case "gate":
      return fenceModel(size, true);
    case "mailbox":
      return mailboxModel(size);
    case "sprinkler":
      return sprinklerModel(size);
    case "hose-reel":
      return hoseReelModel(size);
    case "rain-barrel":
      return rainBarrelModel(size);
    case "pool":
      return poolModel(size);
    case "hot-tub":
      return hotTubModel(size);
    case "awning":
      return awningModel(size);
    case "garden-shed":
      return shedModel(size);

    // ── 建筑结构 ──
    case "stairs":
      return stairsModel(size);
    case "spiral-stairs":
      return spiralStairsModel(size);
    case "railing":
      return railingModel(size);
    case "column":
      return columnModel(size);
    case "partition":
      return partitionModel(size);
    case "screen-divider":
      return screenDividerModel(size);
    case "arch":
      return archModel(size);
    case "fireplace":
      return fireplaceModel(size);
    case "steps":
      return stepsModel(size);

    // ── 儿童 ──
    case "changing-table":
      return changingTableModel(size);
    case "high-chair":
      return highChairModel(size);
    case "study-desk":
      return studyDeskModel(size);
    case "toy-box":
      return toyBoxModel(size);
    case "rocking-horse":
      return rockingHorseModel(size);
    case "swing":
      return swingModel(size);
    case "slide":
      return slideModel(size);
    case "trampoline":
      return trampolineModel(size);
    case "sandbox":
      return sandboxModel(size);
    case "playhouse":
      return playhouseModel(size);

    // ── 健身 ──
    case "treadmill":
      return treadmillModel(size);
    case "exercise-bike":
      return exerciseBikeModel(size);
    case "elliptical":
      return ellipticalModel(size);
    case "rowing-machine":
      return rowingMachineModel(size);
    case "weight-rack":
      return weightRackModel(size);
    case "dumbbell-rack":
      return dumbbellRackModel(size);
    case "kettlebell":
      return kettlebellModel(size);
    case "pull-up-bar":
      return pullUpBarModel(size);
    case "punching-bag":
      return punchingBagModel(size);
    case "massage-chair":
      return massageChairModel(size);

    // ── 宠物 ──
    case "pet-bed":
      return petBedModel(size);
    case "pet-bowl":
      return petBowlModel(size);
    case "cat-tree":
      return catTreeModel(size);
    case "pet-crate":
      return petCrateModel(size);
    case "litter-box":
      return litterBoxModel(size);
    case "aquarium":
      return aquariumModel(size);
    case "terrarium":
      return terrariumModel(size);
    case "bird-cage":
      return birdCageModel(size);
    case "dog-house":
      return dogHouseModel(size);
    case "pet-gate":
      return petGateModel(size);

    default:
      return null;
  }
}

/** 统一入口：任何目录 key 的 3D 零件都从这里取。 */
export function buildModel(type: string, size: ModelSize): Part[] {
  return buildDeviceParts(type, size) ?? buildFamilyParts(type, size) ?? buildFurnitureParts(type, size);
}
