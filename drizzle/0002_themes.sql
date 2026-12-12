CREATE TABLE theme (code TEXT NOT NULL REFERENCES company(code), topic TEXT NOT NULL, evidence TEXT NOT NULL, source TEXT NOT NULL, reviewed TEXT NOT NULL, PRIMARY KEY(code,topic));
