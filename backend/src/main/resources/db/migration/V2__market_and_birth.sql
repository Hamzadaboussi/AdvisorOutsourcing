-- the marketplace name shown on every client avatar, and the birth data an advisor keeps for a client
UPDATE account SET label = 'Nebula' WHERE id = 'acc-1';
ALTER TABLE client_file ADD COLUMN birth_date  VARCHAR(10);   -- yyyy-mm-dd
ALTER TABLE client_file ADD COLUMN birth_time  VARCHAR(5);    -- hh:mm
ALTER TABLE client_file ADD COLUMN birth_place VARCHAR(80);

-- what an advisor changed in the AI instructions, typing speed and coach sections (one JSON document per advisor)
CREATE TABLE advisor_pref (
    advisor_id  VARCHAR(40) PRIMARY KEY REFERENCES advisor (id),
    body        VARCHAR(60000) NOT NULL,
    updated_at  TIMESTAMP WITH TIME ZONE NOT NULL
);
