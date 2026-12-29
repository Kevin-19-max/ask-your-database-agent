\set ON_ERROR_STOP on
\if :{?verification_token}
\else
    \echo 'Refusing SQL verification: disposable runner token missing.'
    \quit 1
\endif
\if :{?verification_data_dir}
\else
    \echo 'Refusing SQL verification: disposable data directory missing.'
    \quit 1
\endif
SELECT coalesce(current_setting('data_directory') = :'verification_data_dir'
    AND current_setting('ayda.verification_token', true) = :'verification_token'
    AND current_database() IN ('ask_your_database','ask_your_database_agent'), false) AS safe_to_test \gset
\if :safe_to_test
\else
    \echo 'Refusing SQL verification: disposable-cluster identity mismatch.'
    \quit 1
\endif
