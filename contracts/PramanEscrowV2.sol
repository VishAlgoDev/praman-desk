// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @dev Minimal ERC-20 surface used by the escrow. Return values are not trusted
///      directly; calls go through low-level wrappers that accept tokens which
///      return nothing and reject tokens which return false.
interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/**
 * @title PramanEscrowV2
 * @notice Three-party ERC-20 escrow with an independent arbiter.
 *
 * Roles
 *  - buyer   : msg.sender of createDeal; funds the deal.
 *  - seller  : submits deliverable digests; receives the seller share.
 *  - arbiter : independent key (must differ from buyer and seller). Never needs
 *              to send a transaction: it signs EIP-191 messages that anyone can relay.
 *
 * Lifecycle
 *  Funded --submitDeliverable--> DeliverableSubmitted
 *  DeliverableSubmitted --rejectDeliverable (arbiter sig)--> Rejected
 *  Rejected --submitDeliverable--> DeliverableSubmitted   (catch / redo loop)
 *  DeliverableSubmitted --settleWithAttestation (arbiter sig)--> Settled | SettledSplit | RejectedRefunded
 *  Funded | DeliverableSubmitted | Rejected --claimTimeoutRefund (after deadline)--> ExpiredRefunded
 *
 * Rejection design choice: rejectDeliverable requires an arbiter signature over
 * rejectionDigest(...) and may be relayed by anyone (including the arbiter). The
 * digest binds the current revision and deliverable digest, so a rejection can
 * only ever apply to the exact submission the arbiter looked at.
 */
contract PramanEscrowV2 {
    enum State {
        None,
        Funded,
        DeliverableSubmitted,
        Rejected,
        Settled,
        SettledSplit,
        RejectedRefunded,
        ExpiredRefunded
    }

    struct Deal {
        address buyer;
        address seller;
        address arbiter;
        address token;
        uint256 amount;
        uint64 deadline;
        uint32 revision;
        State state;
        uint16 wasmScoreBps;
        bytes32 termsHash;
        bytes32 deliverableDigest;
        bytes32 evidenceHash;
        uint256 sellerPaid;
        uint256 buyerRefunded;
        bytes32 settlementDigest;
    }

    bytes32 public constant REJECT_TYPEHASH = keccak256("PramanEscrowV2.Reject");

    /// @dev secp256k1n / 2. Signatures with s above this are malleable duplicates.
    uint256 private constant HALF_N = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    error Reentrancy();
    error ZeroAddress();
    error SellerIsBuyer();
    error ArbiterIsBuyer();
    error ArbiterIsSeller();
    error ZeroAmount();
    error DeadlineInPast();
    error ReceivedMismatch();
    error DealNotFound();
    error InvalidState();
    error NotSeller();
    error ZeroDigest();
    error SplitMismatch();
    error ScoreOutOfRange();
    error NonceUsed();
    error BadSignature();
    error NotExpired();
    error TokenCallFailed();

    event DealFunded(
        uint256 indexed dealId,
        address indexed buyer,
        address indexed seller,
        address arbiter,
        address token,
        uint256 amount,
        uint64 deadline,
        bytes32 termsHash
    );
    event DeliverableSubmitted(
        uint256 indexed dealId,
        uint32 revision,
        bytes32 deliverableDigest,
        bytes32 evidenceHash
    );
    event DeliverableRejected(
        uint256 indexed dealId,
        uint32 revision,
        bytes32 deliverableDigest,
        bytes32 reasonHash
    );
    event DealSettled(
        uint256 indexed dealId,
        State state,
        uint256 sellerAmount,
        uint256 buyerRefund,
        bytes32 deliverableDigest,
        bytes32 wasmDigest,
        bytes32 receiptsMerkleRoot,
        uint16 wasmScoreBps,
        bytes32 evalNonce,
        bytes32 attestationDigest
    );
    event TimeoutRefunded(uint256 indexed dealId, uint256 amount);

    uint256 private _locked = 1;
    uint256 public dealCount;
    mapping(uint256 => Deal) private _deals;
    mapping(bytes32 => bool) public usedNonce;

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    // ------------------------------------------------------------------ views

    function getDeal(uint256 dealId) external view returns (Deal memory) {
        if (dealId >= dealCount) revert DealNotFound();
        return _deals[dealId];
    }

    /// @notice Digest the arbiter signs (EIP-191 personal_sign over these 32 raw bytes)
    ///         to authorise settleWithAttestation. Uses the deal's current deliverableDigest.
    function attestationDigest(
        uint256 dealId,
        uint256 sellerAmount,
        uint256 buyerRefund,
        bytes32 wasmDigest,
        bytes32 receiptsMerkleRoot,
        uint16 wasmScoreBps,
        bytes32 evalNonce
    ) public view returns (bytes32) {
        if (dealId >= dealCount) revert DealNotFound();
        return keccak256(
            abi.encode(
                block.chainid,
                address(this),
                dealId,
                _deals[dealId].deliverableDigest,
                sellerAmount,
                buyerRefund,
                wasmDigest,
                receiptsMerkleRoot,
                wasmScoreBps,
                evalNonce
            )
        );
    }

    /// @notice Digest the arbiter signs (EIP-191) to reject the current submission.
    function rejectionDigest(uint256 dealId, bytes32 reasonHash) public view returns (bytes32) {
        if (dealId >= dealCount) revert DealNotFound();
        Deal storage d = _deals[dealId];
        return keccak256(
            abi.encode(
                REJECT_TYPEHASH,
                block.chainid,
                address(this),
                dealId,
                d.revision,
                d.deliverableDigest,
                reasonHash
            )
        );
    }

    // -------------------------------------------------------------- mutations

    function createDeal(
        address seller,
        address arbiter,
        address token,
        uint256 amount,
        uint64 deadline,
        bytes32 termsHash
    ) external nonReentrant returns (uint256 dealId) {
        if (seller == address(0) || arbiter == address(0) || token == address(0)) revert ZeroAddress();
        if (seller == msg.sender) revert SellerIsBuyer();
        if (arbiter == msg.sender) revert ArbiterIsBuyer();
        if (arbiter == seller) revert ArbiterIsSeller();
        if (amount == 0) revert ZeroAmount();
        if (deadline <= block.timestamp) revert DeadlineInPast();

        dealId = dealCount;
        dealCount = dealId + 1;

        Deal storage d = _deals[dealId];
        d.buyer = msg.sender;
        d.seller = seller;
        d.arbiter = arbiter;
        d.token = token;
        d.amount = amount;
        d.deadline = deadline;
        d.state = State.Funded;
        d.termsHash = termsHash;

        // Interaction last; balance delta guards against fee-on-transfer tokens
        // (the deal amount must be exactly what the escrow received).
        uint256 before = _balanceOf(token);
        _safeTransferFrom(token, msg.sender, amount);
        if (_balanceOf(token) - before != amount) revert ReceivedMismatch();

        emit DealFunded(dealId, msg.sender, seller, arbiter, token, amount, deadline, termsHash);
    }

    function submitDeliverable(uint256 dealId, bytes32 deliverableDigest, bytes32 evidenceHash)
        external
        nonReentrant
    {
        Deal storage d = _deal(dealId);
        if (msg.sender != d.seller) revert NotSeller();
        if (d.state != State.Funded && d.state != State.Rejected) revert InvalidState();
        if (deliverableDigest == bytes32(0)) revert ZeroDigest();

        uint32 revision = d.revision + 1;
        d.revision = revision;
        d.deliverableDigest = deliverableDigest;
        d.evidenceHash = evidenceHash;
        d.state = State.DeliverableSubmitted;

        emit DeliverableSubmitted(dealId, revision, deliverableDigest, evidenceHash);
    }

    function rejectDeliverable(uint256 dealId, bytes32 reasonHash, bytes calldata arbiterSig)
        external
        nonReentrant
    {
        Deal storage d = _deal(dealId);
        if (d.state != State.DeliverableSubmitted) revert InvalidState();
        if (_recover(rejectionDigest(dealId, reasonHash), arbiterSig) != d.arbiter) revert BadSignature();

        d.state = State.Rejected;
        emit DeliverableRejected(dealId, d.revision, d.deliverableDigest, reasonHash);
    }

    function settleWithAttestation(
        uint256 dealId,
        uint256 sellerAmount,
        uint256 buyerRefund,
        bytes32 wasmDigest,
        bytes32 receiptsMerkleRoot,
        uint16 wasmScoreBps,
        bytes32 evalNonce,
        bytes calldata arbiterSig
    ) external nonReentrant {
        Deal storage d = _deal(dealId);
        if (usedNonce[evalNonce]) revert NonceUsed();
        if (d.state != State.DeliverableSubmitted) revert InvalidState();
        if (sellerAmount + buyerRefund != d.amount) revert SplitMismatch();
        if (wasmScoreBps > 10000) revert ScoreOutOfRange();

        bytes32 digest = attestationDigest(
            dealId, sellerAmount, buyerRefund, wasmDigest, receiptsMerkleRoot, wasmScoreBps, evalNonce
        );
        if (_recover(digest, arbiterSig) != d.arbiter) revert BadSignature();

        // Effects
        usedNonce[evalNonce] = true;
        State finalState = buyerRefund == 0
            ? State.Settled
            : (sellerAmount == 0 ? State.RejectedRefunded : State.SettledSplit);
        d.state = finalState;
        d.sellerPaid = sellerAmount;
        d.buyerRefunded = buyerRefund;
        d.wasmScoreBps = wasmScoreBps;
        d.settlementDigest = digest;

        // Interactions
        if (sellerAmount > 0) _safeTransfer(d.token, d.seller, sellerAmount);
        if (buyerRefund > 0) _safeTransfer(d.token, d.buyer, buyerRefund);

        emit DealSettled(
            dealId,
            finalState,
            sellerAmount,
            buyerRefund,
            d.deliverableDigest,
            wasmDigest,
            receiptsMerkleRoot,
            wasmScoreBps,
            evalNonce,
            digest
        );
    }

    function claimTimeoutRefund(uint256 dealId) external nonReentrant {
        Deal storage d = _deal(dealId);
        State s = d.state;
        if (s != State.Funded && s != State.DeliverableSubmitted && s != State.Rejected) revert InvalidState();
        if (block.timestamp <= d.deadline) revert NotExpired();

        uint256 amount = d.amount;
        d.state = State.ExpiredRefunded;
        d.buyerRefunded = amount;

        _safeTransfer(d.token, d.buyer, amount);
        emit TimeoutRefunded(dealId, amount);
    }

    // -------------------------------------------------------------- internals

    function _deal(uint256 dealId) private view returns (Deal storage) {
        if (dealId >= dealCount) revert DealNotFound();
        return _deals[dealId];
    }

    /// @dev EIP-191 "\x19Ethereum Signed Message:\n32" + digest, then ecrecover with
    ///      65-byte r||s||v, v in {27,28}, s in the lower half order. Returns address(0)
    ///      only if ecrecover fails, which never equals a non-zero arbiter.
    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address signer) {
        if (sig.length != 65) revert BadSignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (uint256(s) > HALF_N) revert BadSignature();
        if (v != 27 && v != 28) revert BadSignature();
        bytes32 ethHash = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
        signer = ecrecover(ethHash, v, r, s);
        if (signer == address(0)) revert BadSignature();
    }

    function _balanceOf(address token) private view returns (uint256) {
        (bool ok, bytes memory data) =
            token.staticcall(abi.encodeWithSelector(IERC20.balanceOf.selector, address(this)));
        if (!ok || data.length < 32) revert TokenCallFailed();
        return abi.decode(data, (uint256));
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, value));
        if (!ok || (data.length != 0 && (data.length < 32 || !abi.decode(data, (bool))))) {
            revert TokenCallFailed();
        }
    }

    function _safeTransferFrom(address token, address from, uint256 value) private {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20.transferFrom.selector, from, address(this), value));
        if (!ok || (data.length != 0 && (data.length < 32 || !abi.decode(data, (bool))))) {
            revert TokenCallFailed();
        }
    }
}
