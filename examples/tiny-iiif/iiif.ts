import { App } from '@tinyhttp/app';
import { Processor, IIIFError, ContentMetadata } from 'iiif-processor';
import fs from 'fs';
import path from 'path';
import { iiifImagePath, iiifpathPrefix, fileTemplate } from './config';

const streamImageFromFile = async ({ id }: { id: string }) => {
  const filename = fileTemplate.replace(/\{\{id\}\}/, id);
  const file = path.join(iiifImagePath, filename);
  if (!fs.existsSync(file)) {
    throw new IIIFError('Not Found', { statusCode: 404 });
  }
  return fs.createReadStream(file);
};

const sendText = (res: any, statusCode: number, message: string) =>
  res.set('Content-Type', 'text/plain').status(statusCode).send(message);

const render = async (req: any, res: any) => {
  try {
    const iiifUrl = `${req.protocol}://${req.get('host')}${req.path}`;
    const iiifProcessor = new Processor(iiifUrl, streamImageFromFile, {
      pathPrefix: iiifpathPrefix,
      debugBorder: !!process.env.DEBUG_IIIF_BORDER
    });

    // The processor writes the body straight to the response, so the headers
    // have to be set in onContent, which runs just before the first byte is
    // written. The processor ends the response when the body is complete.
    const result = await iiifProcessor.execute({
      output: res,
      onContent: ({ contentType, canonicalLink, profileLink }: ContentMetadata) => {
        res.setHeader('Content-Type', contentType);
        res.status(200);
        const links = [
          canonicalLink && `<${canonicalLink}>;rel="canonical"`,
          profileLink && `<${profileLink}>;rel="profile"`
        ].filter(Boolean);
        if (links.length > 0) res.set('Link', links);
      }
    });

    // Redirects and errors are decided before anything is written, so the
    // response is still untouched and can be sent as usual.
    switch (result.type) {
      case 'redirect':
        return res.redirect(result.location, 303);
      case 'error':
        return sendText(res, result.statusCode, result.message);
    }
  } catch (err) {
    if (err.code === 'ERR_STREAM_PREMATURE_CLOSE') {
      // The client went away; there is no one left to respond to.
      return;
    }
    if (res.headersSent) {
      // Streaming had already started, so a status can no longer be sent. The
      // processor has destroyed the response; the client sees a truncated body.
      console.error(`Error while streaming ${req.path}:`, err);
      return;
    }
    return sendText(res, err.statusCode || 500, err.message);
  }
};

function createRouter(version: number) {
  const router = new App();

  router.use((_req, res, next) => {
    res.set('Access-Control-Allow-Headers', '*');
    res.set(
      'Access-Control-Allow-Methods',
      'OPTIONS, HEAD, GET, POST, PUT, DELETE'
    );
    res.set('Access-Control-Allow-Origin', '*');
    next();
  });

  router.options('*', (_req, res) => {
    res.status(204).send('');
  });
  router.get('/', (_req, res) =>
    res.status(200).send(`IIIF v${version}.x endpoint OK`)
  );
  router.get('/:id', render);
  router.get('/:id/info.json', render);
  router.get('/:id/:region/:size/:rotation/:filename', render);

  return router;
}

export default createRouter;
