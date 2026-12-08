export type BoundingBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type Dimensions = {
  width: number;
  height: number;
};
export type ResolvedDimensions = Dimensions | Dimensions[];

export type Format = 'jpg' | 'jpeg' | 'tif' | 'tiff' | 'png' | 'webp';

export type IIIFSpec = {
  id: string;
  info?: boolean;
  region?: string;
  size?: string;
  rotation?: string;
  quality?: string;
  format?: string;
  density?: number;
};

export type ImageGeometry = {
  width?: number;
  height?: number;
  pages?: number;
  sizes?: Dimensions[];
  tileWidth?: number;
  tileHeight?: number;
};

export type MaxDimensions = {
  width?: number;
  height?: number;
  area?: number;
};

export type Quality = 'color' | 'gray' | 'bitonal' | 'default';

export type ContentMetadata = {
  type: 'content';
  canonicalLink?: string;
  profileLink?: string;
  contentType: string;
};

export type ContentResult = ContentMetadata & {
  body: Buffer | string;
};

export type OutputTarget = string | NodeJS.WritableStream;

export type ContentLocationResult = ContentMetadata & {
  location: OutputTarget;
};

export type ExecuteOptions = {
  output?: OutputTarget;
  onContent?: (metadata: ContentMetadata) => void | Promise<void>;
};

export type RedirectResult = {
  type: 'redirect';
  location: string;
};

export type ErrorResult = {
  type: 'error';
  message: string;
  statusCode: number;
};

export type ProcessorResult = ContentResult | RedirectResult | ErrorResult;

export type OutputProcessorResult =
  | ContentLocationResult
  | RedirectResult
  | ErrorResult;
