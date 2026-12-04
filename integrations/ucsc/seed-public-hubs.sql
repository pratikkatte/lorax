-- hgHubConnect looks up every unregistered public URL before showing either tab.
-- Use the imported public catalog to allocate local IDs. UCSC checks a hub's
-- live contents when it is connected. Keep existing IDs, errors and sessions.
DELIMITER //
BEGIN NOT ATOMIC
    IF COALESCE(GET_LOCK('central_hubStatus', 30), 0) <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Could not acquire UCSC hub registration lock';
    END IF;
    INSERT INTO hubStatus
        (hubUrl, shortLabel, longLabel, dbCount, dbList, status,
         lastOkTime, lastNotOkTime, errorMessage, firstAdded)
    SELECT p.hubUrl, p.shortLabel, p.longLabel, p.dbCount, p.dbList,
           0, '', '', '', NOW()
    FROM hubPublic AS p
    LEFT JOIN hubStatus AS s ON s.hubUrl = p.hubUrl
    WHERE s.id IS NULL;
    DO RELEASE_LOCK('central_hubStatus');
END//
DELIMITER ;
