-- Data: Asel Kamza's video introduction (served by the web app from
-- public/videos/founders/asel-kamza/intro.mp4) replaces her photo on her page.
UPDATE "Founder"
SET
  "videoUrl" = '/videos/founders/asel-kamza/intro.mp4',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'asel-kamza';
