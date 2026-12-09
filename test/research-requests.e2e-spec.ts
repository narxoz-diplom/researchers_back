import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { GlobalExceptionFilter } from './../src/common/filters/global-exception.filter';
import { PrismaService } from './../src/prisma/prisma.service';
import {
  registerVerified,
  SEED_ADMIN_EMAIL,
  tokensFor,
  uniqueEmail,
} from './helpers';

describe('Research service requests (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  let subscriberToken: string;
  let subscriberId: string;

  const http = () => request(app.getHttpServer());

  const validRequest = (overrides: Record<string, unknown> = {}) => ({
    serviceId: 'data-analysis',
    fullName: 'Айгерим Серікқызы',
    email: uniqueEmail('research'),
    phone: '+7 701 123 45 67',
    organization: 'Университет',
    problem: 'Собрали анкеты 300 студентов, не знаем, как их обработать.',
    goal: 'Связан ли доход семьи с успеваемостью студентов.',
    dataInfo: 'Excel-файл, 300 строк, 40 вопросов',
    deadline: 'month',
    language: 'kk',
    consent: true,
    ...overrides,
  });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);

    adminToken = (await tokensFor(app, SEED_ADMIN_EMAIL)).accessToken;
    const subscriber = await registerVerified(app, {
      email: uniqueEmail('research-sub'),
      password: 'Password1!',
      fullName: 'Research Subscriber',
      role: 'SUBSCRIBER',
    });
    subscriberToken = subscriber.body.accessToken;
    subscriberId = subscriber.body.user.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('a guest leaves a request; it is stored as NEW without an account', async () => {
    const body = validRequest();
    const res = await http()
      .post('/api/v1/research-requests')
      .send(body)
      .expect(201);
    const created = res.body as { id: string; email?: string };
    expect(created.id).toBeTruthy();
    // The public reply does not echo personal data back.
    expect(created.email).toBeUndefined();

    const stored = await prisma.researchRequest.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(stored.status).toBe('NEW');
    expect(stored.userId).toBeNull();
    expect(stored.serviceId).toBe('data-analysis');
    expect(stored.language).toBe('kk');
    expect(stored.email).toBe(body.email);
  });

  it('a signed-in client gets the request linked to the account', async () => {
    const res = await http()
      .post('/api/v1/research-requests')
      .set('Authorization', `Bearer ${subscriberToken}`)
      .send(validRequest({ phone: '', organization: '  ', dataInfo: '' }))
      .expect(201);

    const stored = await prisma.researchRequest.findUniqueOrThrow({
      where: { id: (res.body as { id: string }).id },
    });
    expect(stored.userId).toBe(subscriberId);
    // Empty optional answers are stored as null, not as empty strings.
    expect(stored.phone).toBeNull();
    expect(stored.organization).toBeNull();
    expect(stored.dataInfo).toBeNull();
  });

  it('rejects an unknown service, a short problem and a missing consent', async () => {
    await http()
      .post('/api/v1/research-requests')
      .send(validRequest({ serviceId: 'astrology' }))
      .expect(400);
    await http()
      .post('/api/v1/research-requests')
      .send(validRequest({ problem: 'Коротко' }))
      .expect(400);
    await http()
      .post('/api/v1/research-requests')
      .send(validRequest({ consent: false }))
      .expect(400);
  });

  it('a guest orders a transcription by link; it lands in the same inbox', async () => {
    const email = uniqueEmail('transcription');
    const res = await http()
      .post('/api/v1/research-requests/transcription')
      .send({
        fullName: 'Ерлан Сәрсенов',
        email,
        mediaUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mediaLanguage: 'mixed',
        durationMinutes: 45,
        deadline: 'urgent',
        details: 'Нужны тайм-коды и имена спикеров',
        phone: '',
        consent: true,
      })
      .expect(201);

    const stored = await prisma.researchRequest.findUniqueOrThrow({
      where: { id: (res.body as { id: string }).id },
    });
    expect(stored).toMatchObject({
      serviceId: 'transcription',
      email,
      mediaUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      mediaLanguage: 'mixed',
      durationMinutes: 45,
      deadline: 'urgent',
      dataInfo: 'Нужны тайм-коды и имена спикеров',
      problem: null,
      goal: null,
      phone: null,
      status: 'NEW',
      userId: null,
    });
  });

  it('a transcription needs a web link, a known language and consent', async () => {
    const base = {
      fullName: 'Ерлан Сәрсенов',
      email: uniqueEmail('transcription-bad'),
      mediaUrl: 'https://drive.google.com/file/d/abc/view',
      mediaLanguage: 'kk',
      consent: true,
    };
    for (const overrides of [
      { mediaUrl: 'не ссылка' },
      { mediaUrl: 'ftp://example.com/a.mp3' },
      { mediaUrl: undefined },
      { mediaLanguage: 'en' },
      { durationMinutes: 0 },
      { deadline: 'month' },
      { consent: false },
    ]) {
      await http()
        .post('/api/v1/research-requests/transcription')
        .send({ ...base, ...overrides })
        .expect(400);
    }
  });

  it('a filled spam trap is answered as usual but nothing is stored', async () => {
    const body = validRequest({ website: 'https://spam.example' });
    await http().post('/api/v1/research-requests').send(body).expect(201);
    const count = await prisma.researchRequest.count({
      where: { email: body.email },
    });
    expect(count).toBe(0);
  });

  it('only admins list requests and change their status', async () => {
    const res = await http()
      .post('/api/v1/research-requests')
      .send(validRequest({ serviceId: 'survey' }))
      .expect(201);
    const id = (res.body as { id: string }).id;

    await http().get('/api/v1/admin/research-requests').expect(401);
    await http()
      .get('/api/v1/admin/research-requests')
      .set('Authorization', `Bearer ${subscriberToken}`)
      .expect(403);

    const list = await http()
      .get('/api/v1/admin/research-requests?status=NEW')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const items = list.body as { id: string; status: string }[];
    expect(items.some((r) => r.id === id)).toBe(true);
    expect(items.every((r) => r.status === 'NEW')).toBe(true);

    const updated = await http()
      .patch(`/api/v1/admin/research-requests/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'IN_PROGRESS', adminNote: 'Созвон в пятницу' })
      .expect(200);
    expect(updated.body).toMatchObject({
      status: 'IN_PROGRESS',
      adminNote: 'Созвон в пятницу',
    });

    const cleared = await http()
      .patch(`/api/v1/admin/research-requests/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminNote: '' })
      .expect(200);
    expect((cleared.body as { adminNote: string | null }).adminNote).toBeNull();

    const stats = await http()
      .get('/api/v1/admin/research-requests/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      (stats.body as { IN_PROGRESS: number }).IN_PROGRESS,
    ).toBeGreaterThanOrEqual(1);

    await http()
      .patch('/api/v1/admin/research-requests/missing-id')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DONE' })
      .expect(404);
  });
});
