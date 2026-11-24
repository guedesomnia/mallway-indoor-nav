export type CategoryType =
  | 'food'
  | 'apparel'
  | 'beauty'
  | 'electronics'
  | 'home'
  | 'kids'
  | 'sports'
  | 'pharmacy'
  | 'entertainment'
  | 'service'
  | 'bank'
  | 'restroom'
  | 'parking'
  | 'info'
  | 'dock';

export interface Point {
  x: number;
  y: number;
}

export interface CourierPickupInfo {
  isRestricted: boolean;
  windowName?: string;
  notes?: string;
}

export interface StoreUnit {
  id: string;
  floorId: string;
  name: string;
  code?: string;
  category: CategoryType;
  polygon: Point[];
  color?: string;
  door: Point; // Coordenada da porta de entrada
  doorNodeId?: string; // Nó do grafo que representa a porta (ligação explícita; sem ela vale o nó mais próximo da porta)
  courierPickup?: CourierPickupInfo;
  operatingHours?: string;
  description?: string;
  customerNotes?: string;
  phone?: string;
  logo?: string;
  bgColor?: string;
  logoColor?: string;
  sector?: string;
  distance?: number;
}

export type WayNodeType = 
  | 'corridor' 
  | 'entrance' 
  | 'courier_parking' 
  | 'dock' 
  | 'vertical_connector' 
  | 'qr_anchor';

export interface WayNode {
  id: string;
  floorId: string;
  x: number;
  y: number;
  type: WayNodeType;
  label?: string;
  connectorId?: string; // Se vinculado a escada/elevador
}

export interface WayEdge {
  id: string;
  floorId: string;
  nodeA: string;
  nodeB: string;
  distance: number;
  courierOnly?: boolean;
  accessible?: boolean; // false se tiver degraus
}

export type VerticalType = 'elevator' | 'escalator' | 'stairs' | 'ramp';

export interface VerticalConnector {
  id: string;
  name: string;
  type: VerticalType;
  accessible: boolean;
  courierAllowed: boolean;
  connections: {
    floorId: string;
    nodeId: string;
  }[];
}

export interface FloorLevel {
  id: string;
  name: string;
  shortName: string; // "SS", "T", "L1", "L2"
  elevation: number;
  width: number;
  height: number;
  backgroundImage?: string;
  backgroundOpacity?: number;
  metersPerPixel?: number; // Escala real do piso. Sem calibração o mapa não é publicável
  scaleCalibrated?: boolean;
  /**
   * Para onde aponta o "para cima" da planta, em graus da bússola (0 = norte, 90 = leste).
   * Medido com o próprio celular, então já está no mesmo referencial da bússola do aparelho.
   * Sem ele o modo imersivo mostra só a próxima curva, sem apontar a direção real.
   */
  northDeg?: number;
}

/** Onde o shopping fica: usado para recusar acesso de quem não está lá. */
export interface MallLocation {
  lat: number;
  lng: number;
  /** Raio que conta como "dentro do shopping", em metros (inclui estacionamento). */
  radiusM: number;
}

export interface BuildingMap {
  id: string;
  name: string;
  address: string;
  city?: string;
  state?: string;
  status?: 'active' | 'deploying' | 'draft';
  location?: MallLocation;
  logoBadge?: string;
  floors: FloorLevel[];
  units: StoreUnit[];
  nodes: WayNode[];
  edges: WayEdge[];
  verticalConnectors: VerticalConnector[];
}

export type UserProfile = 'courier' | 'customer';

export interface RouteInstruction {
  id: string;
  floorId: string;
  floorName: string;
  title: string;
  description: string;
  iconType: 'start' | 'walk' | 'elevator' | 'stairs' | 'escalator' | 'dock' | 'destination' | 'qr';
  estimatedSeconds: number;
  hasPhoto?: boolean;
  photoDescription?: string;
  /** Só nas trocas de piso: qual conector usar e para onde ele leva. */
  connector?: { name: string; type: VerticalType; toFloorId: string; up: boolean };
}

export interface RouteResult {
  floorSegments: {
    floorId: string;
    points: Point[];
    distanceMeters: number;
  }[];
  totalDistanceMeters: number;
  estimatedMinutes: number;
  instructions: RouteInstruction[];
}

/** Arquivo publicado pelo servidor em /p/{mall}/latest.json e consumido pelo PWA. */
export interface MapPackage {
  schemaVersion: number;
  mallId: string;
  version: number;
  publishedAt: string;
  contentHash: string;
  map: BuildingMap;
}
