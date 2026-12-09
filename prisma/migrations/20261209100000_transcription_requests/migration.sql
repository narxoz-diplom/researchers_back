-- AlterTable: transcription requests share the research requests inbox
ALTER TABLE "ResearchRequest" ALTER COLUMN "problem" DROP NOT NULL,
ALTER COLUMN "goal" DROP NOT NULL,
ADD COLUMN     "durationMinutes" INTEGER,
ADD COLUMN     "mediaLanguage" TEXT,
ADD COLUMN     "mediaUrl" TEXT;
