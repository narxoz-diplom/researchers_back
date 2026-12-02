import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { GlobalExceptionFilter } from './../src/common/filters/global-exception.filter';
import { registerVerified } from './helpers';

describe('Courses (e2e)', () => {
  let app: INestApplication<App>;
  let adminToken: string;
  let authorToken: string;
  let subscriberToken: string;
  let courseId: string;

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

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: process.env.SEED_ADMIN_EMAIL ?? 'admin@researchers.local',
        password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!',
      });
    adminToken = (adminLogin.body as { accessToken: string }).accessToken;

    const authorEmail = `author-${Date.now()}@test.local`;
    const authorRegister = await registerVerified(app, {
      email: authorEmail,
      password: 'Password1!',
      fullName: 'Course Author',
      role: 'AUTHOR',
    });
    const authorId = (authorRegister.body as { user: { id: string } }).user.id;
    authorToken = (authorRegister.body as { accessToken: string }).accessToken;

    await request(app.getHttpServer())
      .patch(`/api/v1/users/${authorId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'AUTHOR' });

    const authorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: authorEmail, password: 'Password1!' });
    authorToken = (authorLogin.body as { accessToken: string }).accessToken;

    const subRegister = await registerVerified(app, {
      email: `sub-${Date.now()}@test.local`,
      password: 'Password1!',
      fullName: 'Subscriber',
      role: 'SUBSCRIBER',
    });
    subscriberToken = (subRegister.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('author creates, publishes, and lists own courses', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        title: 'Test Course',
        description: 'Course description for e2e',
      })
      .expect(201);

    courseId = (createRes.body as { id: string }).id;
    expect((createRes.body as { status: string }).status).toBe('DRAFT');

    const catalogBefore = await request(app.getHttpServer())
      .get('/api/v1/courses')
      .set('Authorization', `Bearer ${subscriberToken}`)
      .expect(200);
    const idsBefore = (
      catalogBefore.body as { data: { id: string }[] }
    ).data.map((c) => c.id);
    expect(idsBefore).not.toContain(courseId);

    await request(app.getHttpServer())
      .post(`/api/v1/courses/${courseId}/publish`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    const mine = await request(app.getHttpServer())
      .get('/api/v1/courses/mine')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect((mine.body as { id: string }[]).some((c) => c.id === courseId)).toBe(
      true,
    );

    const catalogAfter = await request(app.getHttpServer())
      .get('/api/v1/courses')
      .set('Authorization', `Bearer ${subscriberToken}`)
      .expect(200);
    const idsAfter = (catalogAfter.body as { data: { id: string }[] }).data.map(
      (c) => c.id,
    );
    expect(idsAfter).toContain(courseId);
  });

  it('subscriber sees course without content access', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${subscriberToken}`)
      .expect(200);

    const body = res.body as {
      hasAccess: boolean;
      lessons: { content?: string }[];
    };
    expect(body.hasAccess).toBe(false);
    if (body.lessons.length > 0) {
      expect(body.lessons[0].content).toBeUndefined();
    }
  });

  it('author has full access to own course', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/courses/${courseId}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    expect((res.body as { hasAccess: boolean }).hasAccess).toBe(true);
  });

  it('admin can create a course on behalf of an author; authors cannot', async () => {
    const me = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    const authorId = (me.body as { id: string }).id;

    const res = await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Imported for author',
        description: 'x',
        category: 'tools',
        authorId,
      })
      .expect(201);
    expect((res.body as { author: { id: string } }).author.id).toBe(authorId);

    const mine = await request(app.getHttpServer())
      .get('/api/v1/courses/mine')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(
      (mine.body as { id: string }[]).some(
        (c) => c.id === (res.body as { id: string }).id,
      ),
    ).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'x', description: 'x', authorId: 'nobody' })
      .expect(400);

    const admins = await request(app.getHttpServer())
      .get('/api/v1/users?role=ADMIN')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const adminId = (admins.body as { data: { id: string }[] }).data[0].id;
    await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ title: 'x', description: 'x', authorId: adminId })
      .expect(403);
  });

  it('admin lists, edits, reassigns and deletes an author course', async () => {
    const http = () => request(app.getHttpServer());
    const created = await http()
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ title: 'Author owned', description: 'x', category: 'tools' })
      .expect(201);
    const id = (created.body as { id: string }).id;

    // Studio: an admin sees every course with scope=all; an author only theirs.
    const all = await http()
      .get('/api/v1/courses/mine?scope=all')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((all.body as { id: string }[]).some((c) => c.id === id)).toBe(true);
    const adminOwn = await http()
      .get('/api/v1/courses/mine')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((adminOwn.body as { id: string }[]).some((c) => c.id === id)).toBe(
      false,
    );
    const authorAll = await http()
      .get('/api/v1/courses/mine?scope=all')
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(
      (authorAll.body as { author: { fullName: string } }[]).every(
        (c) => c.author.fullName === 'Course Author',
      ),
    ).toBe(true);

    await http()
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Edited by admin' })
      .expect(200);

    const second = await registerVerified(app, {
      email: `author2-${Date.now()}@test.local`,
      password: 'Password1!',
      fullName: 'Second Author',
      role: 'AUTHOR',
    });
    const secondId = (second.body as { user: { id: string } }).user.id;
    const secondToken = (second.body as { accessToken: string }).accessToken;

    // The owner cannot give the course away; the admin can.
    await http()
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ authorId: secondId })
      .expect(403);
    await http()
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ authorId: 'nobody' })
      .expect(400);
    const moved = await http()
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ authorId: secondId })
      .expect(200);
    expect((moved.body as { author: { id: string } }).author.id).toBe(secondId);
    expect((moved.body as { title: string }).title).toBe('Edited by admin');

    await http()
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ title: 'Not mine anymore' })
      .expect(403);
    const secondMine = await http()
      .get('/api/v1/courses/mine')
      .set('Authorization', `Bearer ${secondToken}`)
      .expect(200);
    expect((secondMine.body as { id: string }[]).some((c) => c.id === id)).toBe(
      true,
    );

    await http()
      .delete(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    await http()
      .get(`/api/v1/courses/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('subscriber cannot create courses', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${subscriberToken}`)
      .send({ title: 'Nope', description: 'Should fail' })
      .expect(403);
  });
});
